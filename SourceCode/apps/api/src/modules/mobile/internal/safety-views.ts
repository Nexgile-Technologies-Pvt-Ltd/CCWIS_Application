import { NotFoundError } from '@ccwis/contracts';
import { safetyCheck, safetyEmergency, safetyLocation } from '@ccwis/db';
import { Controller, Get, Inject, Injectable, Param, ParseUUIDPipe } from '@nestjs/common';
import { and, asc, desc, eq, gte, inArray, isNull } from 'drizzle-orm';
import type { FieldCaseKind } from '../../../common/field-work.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { RequirePermission, USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { CurrentActor } from '../../platform/platform.api.js';
import { RECORD_TYPE } from './briefcase.js';

/** Emergencies stay on the supervisor's list this long after they were raised. */
const RECENT_EMERGENCY_MS = 24 * 3_600_000;

type Position = { time: string; latitude: number; longitude: number; accuracy: number | null };
const position = (r: typeof safetyLocation.$inferSelect): Position => ({
  time: r.recordedAt.toISOString(),
  latitude: r.latitude,
  longitude: r.longitude,
  accuracy: r.accuracyM,
});

/**
 * What a supervisor sees of worker safety (C14; MOB-SAFE-02, MOB-SAFE-03; TA676 "supervisor sees
 * the worker's location"). Who may see positions, and for how long they are kept, is decision D22;
 * until it is made, a visit or an emergency is read by its worker and by the supervisor it alerts,
 * nobody else, and every read of positions is audited. CCWIS's web screen for it is not built yet.
 */
@Injectable()
export class SafetyViews {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
  ) {}

  /** The open visits the user supervises, and the emergencies of the last day that alerted them. */
  mine(actor: ActorContext) {
    return this.uow.run(actor, async (tx) => {
      const visits = await tx.db
        .select()
        .from(safetyCheck)
        .where(and(eq(safetyCheck.supervisorId, actor.userId), isNull(safetyCheck.checkedOutAt)))
        .orderBy(asc(safetyCheck.expectedEndAt));
      const emergencies = await tx.db
        .select()
        .from(safetyEmergency)
        .where(
          and(
            eq(safetyEmergency.supervisorId, actor.userId),
            gte(safetyEmergency.raisedAt, new Date(tx.now.getTime() - RECENT_EMERGENCY_MS)),
          ),
        )
        .orderBy(desc(safetyEmergency.raisedAt));
      const names = await this.users.names(
        tx,
        [...visits, ...emergencies].map((r) => r.userId),
      );
      const last = await this.lastPositions(
        tx,
        visits.filter((v) => v.locationConsent).map((v) => v.id),
      );
      if (last.size)
        await this.viewed(
          tx,
          [...last.keys()].map((id) => ({ checkId: id })),
        );
      return {
        visits: visits.map((v) => ({
          ...this.visit(v, names),
          lastPosition: last.get(v.id) ?? null,
        })),
        emergencies: emergencies.map((e) => this.emergencyRow(e, names)),
      };
    });
  }

  /** One visit with its positions, for its worker or the supervisor it alerts. */
  visitOf(actor: ActorContext, id: string) {
    return this.uow.run(actor, async (tx) => {
      const [v] = await tx.db.select().from(safetyCheck).where(eq(safetyCheck.id, id));
      if (!v || ![v.userId, v.supervisorId].includes(actor.userId))
        throw new NotFoundError('Visit not found.');
      const points = await tx.db
        .select()
        .from(safetyLocation)
        .where(eq(safetyLocation.checkId, id))
        .orderBy(asc(safetyLocation.recordedAt));
      if (points.length) await this.viewed(tx, [{ checkId: id }]);
      return { ...this.visit(v, await this.users.names(tx, [v.userId])), positions: points.map(position) };
    });
  }

  /** One emergency with its positions, for its worker or the supervisor it alerted. */
  emergencyOf(actor: ActorContext, id: string) {
    return this.uow.run(actor, async (tx) => {
      const [e] = await tx.db.select().from(safetyEmergency).where(eq(safetyEmergency.id, id));
      if (!e || ![e.userId, e.supervisorId].includes(actor.userId))
        throw new NotFoundError('Emergency not found.');
      const points = await tx.db
        .select()
        .from(safetyLocation)
        .where(eq(safetyLocation.emergencyId, id))
        .orderBy(asc(safetyLocation.recordedAt));
      if (points.length) await this.viewed(tx, [{ emergencyId: id }]);
      return {
        ...this.emergencyRow(e, await this.users.names(tx, [e.userId])),
        positions: points.map(position),
      };
    });
  }

  private visit(v: typeof safetyCheck.$inferSelect, names: Record<string, string>) {
    return {
      id: v.id,
      userId: v.userId,
      workerName: names[v.userId] ?? null,
      caseKind: v.caseKind,
      caseId: v.caseId,
      recordType: RECORD_TYPE[v.caseKind as FieldCaseKind],
      checkedInAt: v.checkedInAt.toISOString(),
      expectedEndAt: v.expectedEndAt.toISOString(),
      checkedOutAt: v.checkedOutAt?.toISOString() ?? null,
      overdueAlertedAt: v.overdueAlertedAt?.toISOString() ?? null,
      locationConsent: v.locationConsent,
    };
  }

  private emergencyRow(e: typeof safetyEmergency.$inferSelect, names: Record<string, string>) {
    return {
      id: e.id,
      userId: e.userId,
      workerName: names[e.userId] ?? null,
      activityId: e.activityId,
      called: e.called,
      raisedAt: e.raisedAt.toISOString(),
      alertedAt: e.alertedAt?.toISOString() ?? null,
    };
  }

  /** The newest position of each visit. */
  private async lastPositions(tx: Tx, checkIds: readonly string[]): Promise<Map<string, Position>> {
    if (!checkIds.length) return new Map();
    const rows = await tx.db
      .select()
      .from(safetyLocation)
      .where(inArray(safetyLocation.checkId, [...checkIds]))
      .orderBy(desc(safetyLocation.recordedAt));
    const out = new Map<string, Position>();
    for (const r of rows) if (r.checkId && !out.has(r.checkId)) out.set(r.checkId, position(r));
    return out;
  }

  /** Every read of a worker's positions is in the audit trail (MOB-SEC-11). */
  private async viewed(tx: Tx, what: readonly ({ checkId: string } | { emergencyId: string })[]) {
    for (const w of what)
      await tx.audit({
        action: 'mobile.safety-location-viewed',
        entityType: 'checkId' in w ? 'mobile.safety-check' : 'mobile.safety-emergency',
        entityId: 'checkId' in w ? w.checkId : w.emergencyId,
      });
  }
}

/** GET /mobile/safety/…: any signed-in user; each row is limited to its worker and supervisor. */
@Controller('mobile/safety')
export class SafetyController {
  constructor(private readonly views: SafetyViews) {}

  @Get()
  @RequirePermission('platform.session.read', 'read')
  mine(@CurrentActor() actor: ActorContext) {
    return this.views.mine(actor);
  }

  @Get('visits/:id')
  @RequirePermission('platform.session.read', 'read')
  visit(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: ActorContext) {
    return this.views.visitOf(actor, id);
  }

  @Get('emergencies/:id')
  @RequirePermission('platform.session.read', 'read')
  emergency(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: ActorContext) {
    return this.views.emergencyOf(actor, id);
  }
}
