import {
  ConcurrencyConflictError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '@ccwis/contracts';
import { changePackage, configurationObject, configurationVersion } from '@ccwis/db';
import { type Actor, assertCanApprove, availableActions, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, max } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { ROLE_CONFIG_APPLIER, type RoleConfigApplier } from '../../authz/authz.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { CONFIG_EVENTS, type ChangePackageView, type ConfigObjectType } from '../config.api.js';
import { CHANGE_PACKAGE_WORKFLOW } from './change-package.workflow.js';
import { PAYLOAD_SCHEMAS } from './payload-schemas.js';
import { promoteVersions } from './promotion.js';
import { findDanglingReferences } from './references.js';

type PackageRow = typeof changePackage.$inferSelect;
export type TransitionAction = 'submit' | 'return' | 'approve' | 'promote';

const EVENTS: Record<TransitionAction, (typeof CONFIG_EVENTS)[keyof typeof CONFIG_EVENTS]> = {
  submit: CONFIG_EVENTS.packageSubmitted,
  return: CONFIG_EVENTS.packageReturned,
  approve: CONFIG_EVENTS.packageApproved,
  promote: CONFIG_EVENTS.packagePromoted,
};

/** Change packages: the unit of configuration governance (phase 2 §5.1; ADR-0004). */
@Injectable()
export class ChangePackageService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(ROLE_CONFIG_APPLIER) private readonly roles: RoleConfigApplier,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
  ) {}

  list(actor: ActorContext, capabilities: readonly string[]): Promise<ChangePackageView[]> {
    return this.uow.run(actor, async (tx) => {
      const rows = await tx.db.select().from(changePackage).orderBy(desc(changePackage.createdAt)).limit(50);
      return Promise.all(rows.map((row) => this.view(tx, row, capabilities)));
    });
  }

  get(actor: ActorContext, id: string, capabilities: readonly string[]): Promise<ChangePackageView> {
    return this.uow.run(actor, async (tx) => this.view(tx, await this.load(tx, id), capabilities));
  }

  create(actor: ActorContext, title: string, capabilities: readonly string[]): Promise<ChangePackageView> {
    return this.uow.run(actor, async (tx) => {
      const [row] = await tx.db
        .insert(changePackage)
        .values({
          agencyId: actor.agencyId,
          title,
          workflowVersion: CHANGE_PACKAGE_WORKFLOW.version,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      if (!row) throw new Error('Insert returned nothing');
      await tx.audit({
        action: 'change-package.created',
        entityType: 'config.change_package',
        entityId: row.id,
        after: row,
      });
      return this.view(tx, row, capabilities);
    });
  }

  addVersion(
    actor: ActorContext,
    id: string,
    input: { type: ConfigObjectType; key: string; payload: unknown },
    capabilities: readonly string[],
  ): Promise<ChangePackageView> {
    return this.uow.run(actor, async (tx) => {
      const pkg = await this.load(tx, id);
      if (pkg.status !== 'draft' && pkg.status !== 'returned') {
        throw new InvalidTransitionError('Only a draft or returned package can be changed');
      }
      const parsed = PAYLOAD_SCHEMAS[input.type].safeParse(input.payload);
      if (!parsed.success) {
        throw new ValidationError(
          `The ${input.type} "${input.key}" is not valid`,
          parsed.error.issues.map((i) => ({ field: i.path.join('.'), code: 'INVALID', message: i.message })),
        );
      }
      const objectId = await this.ensureObject(tx, input.type, input.key);
      const [last] = await tx.db
        .select({ n: max(configurationVersion.versionNo) })
        .from(configurationVersion)
        .where(eq(configurationVersion.objectId, objectId));
      const [version] = await tx.db
        .insert(configurationVersion)
        .values({
          agencyId: actor.agencyId,
          objectId,
          changePackageId: pkg.id,
          versionNo: (last?.n ?? 0) + 1,
          payload: parsed.data,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      const updated = await this.bump(tx, pkg, {});
      await tx.audit({
        action: 'configuration-version.added',
        entityType: 'config.configuration_version',
        entityId: version?.id ?? pkg.id,
        after: { type: input.type, key: input.key, versionNo: version?.versionNo },
      });
      return this.view(tx, updated, capabilities);
    });
  }

  transition(
    actor: ActorContext,
    id: string,
    action: TransitionAction,
    expectedVersion: number,
    note: string | undefined,
    capabilities: readonly string[],
  ): Promise<ChangePackageView> {
    return this.uow.run(actor, async (tx) => {
      const pkg = await this.load(tx, id);
      if (pkg.version !== expectedVersion) {
        throw new ConcurrencyConflictError('Someone else changed this package. Reload and try again.');
      }
      const engineActor: Actor = { userId: actor.userId, roles: capabilities };
      const items = await this.items(tx, pkg.id);
      const dangling = action === 'submit' ? await findDanglingReferences(tx, items) : [];
      if (dangling.length > 0)
        throw new ValidationError('The package refers to missing configuration', dangling);
      const guards: Record<string, boolean> = {
        'has-versions': items.length > 0,
        'references-resolve': true,
      };
      const plan = planTransition(
        CHANGE_PACKAGE_WORKFLOW,
        pkg.status,
        action,
        engineActor,
        (g) => guards[g] ?? false,
      );
      if (plan.approvalRequired) {
        assertCanApprove(CHANGE_PACKAGE_WORKFLOW, action, pkg.submittedBy ?? '', engineActor);
      }
      const updated = await this.apply(tx, pkg, action, plan.to, note);
      await tx.audit({
        action: `change-package.${action}`,
        entityType: 'config.change_package',
        entityId: pkg.id,
        before: pkg,
        after: updated,
      });
      await tx.publish({ name: EVENTS[action], aggregateId: pkg.id, payload: { status: plan.to } });
      return this.view(tx, updated, capabilities);
    });
  }

  private async apply(
    tx: Tx,
    pkg: PackageRow,
    action: TransitionAction,
    to: string,
    note?: string,
  ): Promise<PackageRow> {
    const status = to as PackageRow['status'];
    const by = tx.actor.userId;
    if (action === 'submit') return this.bump(tx, pkg, { status, submittedBy: by, submittedAt: tx.now });
    if (action === 'return') return this.bump(tx, pkg, { status, approvalNote: note ?? null });
    if (action === 'approve') {
      await tx.db
        .update(configurationVersion)
        .set({ status: 'approved', updatedBy: by, updatedAt: tx.now })
        .where(eq(configurationVersion.changePackageId, pkg.id));
      return this.bump(tx, pkg, { status, approvedBy: by, approvedAt: tx.now, approvalNote: note ?? null });
    }
    const rows = await tx.db
      .select({ version: configurationVersion, object: configurationObject })
      .from(configurationVersion)
      .innerJoin(configurationObject, eq(configurationObject.id, configurationVersion.objectId))
      .where(eq(configurationVersion.changePackageId, pkg.id));
    await promoteVersions(tx, rows, await this.calendar.today(tx), this.roles);
    return this.bump(tx, pkg, { status, promotedAt: tx.now });
  }

  private async bump(tx: Tx, pkg: PackageRow, changes: Partial<PackageRow>): Promise<PackageRow> {
    const [row] = await tx.db
      .update(changePackage)
      .set({ ...changes, version: pkg.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(changePackage.id, pkg.id), eq(changePackage.version, pkg.version)))
      .returning();
    if (!row) throw new ConcurrencyConflictError('Someone else changed this package. Reload and try again.');
    return row;
  }

  private async load(tx: Tx, id: string): Promise<PackageRow> {
    const [row] = await tx.db.select().from(changePackage).where(eq(changePackage.id, id));
    if (!row) throw new NotFoundError('Change package not found');
    return row;
  }

  private async ensureObject(tx: Tx, type: ConfigObjectType, key: string): Promise<string> {
    const [existing] = await tx.db
      .select({ id: configurationObject.id })
      .from(configurationObject)
      .where(and(eq(configurationObject.type, type), eq(configurationObject.key, key)));
    if (existing) return existing.id;
    const [created] = await tx.db
      .insert(configurationObject)
      .values({
        agencyId: tx.actor.agencyId,
        type,
        key,
        createdBy: tx.actor.userId,
        updatedBy: tx.actor.userId,
      })
      .returning({ id: configurationObject.id });
    if (!created) throw new Error('Insert returned nothing');
    return created.id;
  }

  private items(tx: Tx, packageId: string) {
    return tx.db
      .select({
        type: configurationObject.type,
        key: configurationObject.key,
        payload: configurationVersion.payload,
      })
      .from(configurationVersion)
      .innerJoin(configurationObject, eq(configurationObject.id, configurationVersion.objectId))
      .where(eq(configurationVersion.changePackageId, packageId));
  }

  private async view(tx: Tx, pkg: PackageRow, capabilities: readonly string[]): Promise<ChangePackageView> {
    const versions = await tx.db
      .select({ version: configurationVersion, object: configurationObject })
      .from(configurationVersion)
      .innerJoin(configurationObject, eq(configurationObject.id, configurationVersion.objectId))
      .where(eq(configurationVersion.changePackageId, pkg.id));
    const actor: Actor = { userId: tx.actor.userId, roles: capabilities };
    const actions = availableActions(CHANGE_PACKAGE_WORKFLOW, pkg.status, actor).filter(
      (a) =>
        a !== 'approve' ||
        (pkg.submittedBy !== tx.actor.userId && capabilities.includes('config.change-package.approve')),
    );
    return {
      id: pkg.id,
      version: pkg.version,
      title: pkg.title,
      status: pkg.status,
      createdBy: pkg.createdBy,
      submittedBy: pkg.submittedBy,
      approvedBy: pkg.approvedBy,
      approvalNote: pkg.approvalNote,
      versions: versions.map(({ version, object }) => ({
        id: version.id,
        type: object.type,
        key: object.key,
        versionNo: version.versionNo,
        status: version.status,
        effectiveFrom: version.effectiveFrom,
      })),
      availableActions: actions,
      links: { self: `/api/v1/config/change-packages/${pkg.id}` },
    };
  }
}
