import { InvalidTransitionError, NotFoundError } from '@ccwis/contracts';
import { syncException } from '@ccwis/db';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Injectable,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { and, desc, eq, isNotNull, isNull } from 'drizzle-orm';
import { z } from 'zod';
import type { FieldCaseKind } from '../../../common/field-work.js';
import { parseBody } from '../../../common/zod-body.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { RequirePermission, satisfies, USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { MOBILE_PERMISSIONS } from '../mobile.api.js';
import { Briefcase, RECORD_TYPE } from './briefcase.js';
import { ExceptionQueue } from './exception-queue.js';

/**
 * What the supervisor did with a queued item (technical documentation §7): gave the case back to
 * the worker, who sends it again; had the case's new worker record it; filed it as a document on
 * the case; or, for a conflict an administrator was asked to look at (C17), reviewed it.
 */
const RESOLUTIONS = ['reassigned', 'recorded', 'filed', 'reviewed'] as const;
const ResolveBody = z.object({ action: z.enum(RESOLUTIONS), note: z.string().trim().max(2000).nullish() });
const State = z.enum(['open', 'resolved']).default('open');
/** The resolved list shows the newest items. */
const RESOLVED_LIMIT = 200;

type Row = typeof syncException.$inferSelect;

/**
 * The sync exception queue in the CCWIS web app (C12; MOB-SYNC-04; technical documentation §7,
 * "Supervisors and administrators see the same facts"). A device administrator
 * (`mobile.device.manage`) sees every item; a supervisor sees the items on the cases they now
 * supervise. The queued copy is case content: only the case's supervisor reads it, and each read is
 * audited. Either may record what was done with an item; the device is not told (it keeps the item
 * until its worker deals with it).
 */
@Injectable()
export class ExceptionViews {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly briefcase: Briefcase,
    private readonly queue: ExceptionQueue,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
  ) {}

  async list(actor: ActorContext, principal: Principal, state: 'open' | 'resolved') {
    const rows = await this.uow.run(actor, (tx) =>
      state === 'open'
        ? tx.db
            .select()
            .from(syncException)
            .where(isNull(syncException.resolvedAt))
            .orderBy(syncException.createdAt)
        : tx.db
            .select()
            .from(syncException)
            .where(isNotNull(syncException.resolvedAt))
            .orderBy(desc(syncException.resolvedAt))
            .limit(RESOLVED_LIMIT),
    );
    const admin = isAdmin(principal);
    const visible: { row: Row; supervises: boolean }[] = [];
    for (const row of rows) {
      const supervises = await this.supervises(actor, row);
      if (admin || supervises) visible.push({ row, supervises });
    }
    return this.uow.run(actor, async (tx) => {
      const ids = visible.flatMap(({ row }) => [row.userId, ...(row.resolvedBy ? [row.resolvedBy] : [])]);
      const names = await this.users.names(tx, ids);
      return { items: visible.map(({ row, supervises }) => view(row, names, supervises)) };
    });
  }

  /** One item; the queued copy for the case's supervisor only (audited). */
  async one(actor: ActorContext, principal: Principal, id: string) {
    const row = await this.find(actor, id);
    const supervises = await this.supervises(actor, row);
    if (!supervises && !isAdmin(principal)) throw new NotFoundError('Item not found.');
    return this.uow.run(actor, async (tx) => {
      const names = await this.users.names(tx, [row.userId, ...(row.resolvedBy ? [row.resolvedBy] : [])]);
      const env = supervises ? this.queue.read(row.itemEncrypted) : null;
      if (env)
        await tx.audit({
          action: 'mobile.exception-viewed',
          entityType: 'mobile.sync-exception',
          entityId: row.id,
        });
      const item = env
        ? {
            type: env.type,
            recordId: env.recordId ?? null,
            capturedAt: env.capturedAt ?? null,
            payload: env.payload,
          }
        : null;
      return { ...view(row, names, supervises), item };
    });
  }

  /** Records what was done with an item, once. */
  async resolve(actor: ActorContext, principal: Principal, id: string, body: unknown) {
    const input = parseBody(ResolveBody, body);
    const row = await this.find(actor, id);
    if (!isAdmin(principal) && !(await this.supervises(actor, row)))
      throw new NotFoundError('Item not found.');
    return this.uow.run(actor, async (tx) => {
      const [done] = await tx.db
        .update(syncException)
        .set({
          supervisorAction: input.action,
          resolvedAt: tx.now,
          resolvedBy: actor.userId,
          version: row.version + 1,
          updatedBy: actor.userId,
          updatedAt: tx.now,
        })
        .where(and(eq(syncException.id, id), isNull(syncException.resolvedAt)))
        .returning();
      if (!done) throw new InvalidTransitionError('This item is already resolved.');
      await tx.audit({
        action: 'mobile.exception-resolved',
        entityType: 'mobile.sync-exception',
        entityId: id,
        after: { action: input.action, note: input.note ?? null },
      });
      const names = await this.users.names(tx, [done.userId, actor.userId]);
      return view(done, names, false);
    });
  }

  private async find(actor: ActorContext, id: string): Promise<Row> {
    const [row] = await this.uow.run(actor, (tx) =>
      tx.db.select().from(syncException).where(eq(syncException.id, id)),
    );
    if (!row) throw new NotFoundError('Item not found.');
    return row;
  }

  /** Whether the user supervises the item's case now. */
  private async supervises(actor: ActorContext, row: Row): Promise<boolean> {
    if (!row.caseKind || !row.caseId) return false;
    const found = await this.briefcase
      .source(row.caseKind as FieldCaseKind)
      .caseSupervisor(actor, row.caseId);
    return found?.supervisorId === actor.userId;
  }
}

const isAdmin = (p: Principal) => satisfies(p.permissions?.get(MOBILE_PERMISSIONS.manageDevices), 'use');

function view(row: Row, names: Record<string, string>, supervises: boolean) {
  return {
    id: row.id,
    reason: row.reason,
    commandType: row.commandType,
    caseKind: row.caseKind,
    caseId: row.caseId,
    recordType: row.caseKind ? RECORD_TYPE[row.caseKind as FieldCaseKind] : null,
    userId: row.userId,
    workerName: names[row.userId] ?? null,
    deviceId: row.deviceId,
    queuedAt: row.createdAt.toISOString(),
    /** Whether the copy can be read: by the case's supervisor, when CCWIS holds it. */
    readable: supervises && !!row.itemEncrypted,
    supervisorAction: row.supervisorAction,
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    resolvedByName: row.resolvedBy ? (names[row.resolvedBy] ?? null) : null,
    version: row.version,
  };
}

/** GET /mobile/admin/exceptions…: any signed-in user; each item is limited as ExceptionViews says. */
@Controller('mobile/admin/exceptions')
export class ExceptionController {
  constructor(private readonly views: ExceptionViews) {}

  @Get()
  @RequirePermission('platform.session.read', 'read')
  list(
    @Query('state') state: string | undefined,
    @CurrentActor() actor: ActorContext,
    @CurrentPrincipal() principal: Principal,
  ) {
    return this.views.list(actor, principal, parseBody(State, state));
  }

  @Get(':id')
  @RequirePermission('platform.session.read', 'read')
  one(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: ActorContext,
    @CurrentPrincipal() principal: Principal,
  ) {
    return this.views.one(actor, principal, id);
  }

  @Post(':id/resolve')
  @HttpCode(200)
  @RequirePermission('platform.session.read', 'read')
  resolve(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentActor() actor: ActorContext,
    @CurrentPrincipal() principal: Principal,
  ) {
    return this.views.resolve(actor, principal, id, body);
  }
}
