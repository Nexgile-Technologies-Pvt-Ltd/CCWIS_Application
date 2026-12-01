import { ForbiddenError, NotFoundError } from '@ccwis/contracts';
import { approvalRequest, timer } from '@ccwis/db';
import { type DecisionTable, evaluate } from '@ccwis/engine-rules';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, eq, inArray } from 'drizzle-orm';
import { inScope, unitsInScope } from '../../../common/access-scope.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory, type UserRef } from '../../authz/authz.api.js';
import { ORG_UNITS, type OrgUnitReader, type OrgUnitView } from '../../platform/platform.api.js';
import {
  DEFINITION_READER,
  type DefinitionReader,
  recordLink,
  WORKLOAD_READ,
  type WorkloadItem,
  type WorkloadRegistry,
  type WorkloadSource,
} from '../workflow.api.js';
import {
  dueState,
  type DueState,
  roundScore,
  STANDARD_LABEL,
  standardOf,
  standardStatus,
  type StandardStatus,
  type WorkloadConfig,
  weightOf,
} from './workload-score.js';

/** One team member's row (model2 `sup-workload` Summary and Statistics). */
export interface WorkerLoad {
  readonly userId: string;
  readonly displayName: string;
  readonly roles: readonly string[];
  readonly unit: string | null;
  /** Open items by kind, and by kind and program or response (e.g. investigation → ir, ar). */
  readonly counts: Readonly<Record<string, number>>;
  readonly bySubKind: Readonly<Record<string, Readonly<Record<string, number>>>>;
  readonly openItems: number;
  readonly overdue: number;
  readonly dueSoon: number;
  /** Approvals the worker submitted that wait for a decision. */
  readonly pendingApprovals: number;
  readonly score: number;
  readonly standard: number | null;
  /** score / standard as a percentage, null without a standard. */
  readonly percentOfStandard: number | null;
  readonly status: StandardStatus;
  readonly statusLabel: string;
}

export interface WorkloadItemView extends Omit<WorkloadItem, 'userId'> {
  readonly weight: number;
  readonly nextDueAt: string | null;
  readonly overdue: number;
  readonly dueSoon: number;
}

export interface DueView {
  readonly id: string;
  readonly label: string;
  readonly dueAt: string;
  readonly state: DueState;
  readonly recordId: string;
  readonly number: string | null;
  readonly link: string;
}

type TimerRow = {
  id: string;
  recordType: string;
  recordId: string;
  label: string;
  dueAt: Date;
  owner: string;
};

const DEFAULT_DUE_SOON_DAYS = 3;
const DEFAULT_NEAR_PERCENT = 90;
const tally = (m: Record<string, number>, k: string) => (m[k] = (m[k] ?? 0) + 1);

/**
 * Increment 165 (supervisor workload view; model2 `sup-workload`, RL-CASELOAD; PO 2026-10-19 "unit
 * = team"): per member of the chosen team, the open work each module reports (WorkloadSource), the
 * open timers they own (overdue, due soon), the approvals they wait on, and a weighted score against
 * the configured standard. The teams offered are the data scope of `workflow.workload.read`: unit
 * scope gives the supervisor's team and the units below it; agency scope (the product default)
 * every team. Read only.
 */
@Injectable()
export class WorkloadService implements WorkloadRegistry {
  private readonly sources: WorkloadSource[] = [];

  constructor(
    private readonly uow: UnitOfWork,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(ORG_UNITS) private readonly units: OrgUnitReader,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
  ) {}

  register(source: WorkloadSource): void {
    const taken = new Set(this.sources.flatMap((s) => s.kinds));
    for (const kind of source.kinds)
      if (taken.has(kind)) throw new Error(`Workload kind ${kind} registered twice`);
    this.sources.push(source);
  }

  /** The team's workload: `unitId` or, without one, the actor's home team (else every team in scope). */
  team(actor: ActorContext, unitId: string | undefined) {
    return this.uow.run(actor, async (tx) => {
      const all = await this.units.all(tx);
      const scope = unitsInScope(actor.access, WORKLOAD_READ);
      const offered = all
        .filter((u) => scope === 'all' || scope.includes(u.id))
        .sort((a, b) => a.name.localeCompare(b.name));
      if (unitId) {
        if (!all.some((u) => u.id === unitId)) throw new NotFoundError('The team was not found.');
        if (!offered.some((u) => u.id === unitId))
          throw new ForbiddenError('This team is outside your area.');
      }
      const home = actor.access?.homeOrgUnitId ?? null;
      const selected = unitId ?? (home && offered.some((u) => u.id === home) ? home : null);
      const inTeam = selected ? subtree(all, selected) : null;
      const members = (await this.members(tx)).filter(
        (u) =>
          inScope(actor.access, WORKLOAD_READ, u.homeUnitId) &&
          (!inTeam || (u.homeUnitId !== null && u.homeUnitId !== undefined && inTeam.has(u.homeUnitId))),
      );
      const config = await this.config(tx);
      const { items, timers, pending } = await this.gather(
        tx,
        members.map((m) => m.id),
      );
      return {
        unitId: selected,
        units: offered.map((u) => ({ id: u.id, name: u.name, level: u.level })),
        dueSoonDays: config.dueSoonDays,
        workers: members.map((m) => this.row(m, items, timers, pending, config, tx.now)),
      };
    });
  }

  /** One member's open items and due dates (drill-down); refused outside the actor's scope. */
  worker(actor: ActorContext, userId: string) {
    return this.uow.run(actor, async (tx) => {
      const member = (await this.members(tx)).find((u) => u.id === userId);
      if (!member) throw new NotFoundError('The worker was not found.');
      if (userId !== actor.userId && !inScope(actor.access, WORKLOAD_READ, member.homeUnitId))
        throw new ForbiddenError('This worker is outside your area.');
      const config = await this.config(tx);
      const { items, timers, pending } = await this.gather(tx, [userId]);
      const byRecord = new Map<string, TimerRow[]>();
      for (const t of timers) byRecord.set(t.recordId, [...(byRecord.get(t.recordId) ?? []), t]);
      const numbers = new Map(items.map((i) => [i.recordId, i.number]));
      const state = (d: Date) => dueState(d, tx.now, config.dueSoonDays);
      return {
        worker: this.row(member, items, timers, pending, config, tx.now),
        dueSoonDays: config.dueSoonDays,
        items: items.map((i): WorkloadItemView => {
          const own = byRecord.get(i.recordId) ?? [];
          const { userId: _owner, ...rest } = i;
          return {
            ...rest,
            weight: weightOf(config, i.kind, i.subKind),
            nextDueAt: own[0]?.dueAt.toISOString() ?? null,
            overdue: own.filter((t) => state(t.dueAt) === 'overdue').length,
            dueSoon: own.filter((t) => state(t.dueAt) === 'due-soon').length,
          };
        }),
        due: timers.map((t): DueView => ({
          id: t.id,
          label: t.label,
          dueAt: t.dueAt.toISOString(),
          state: state(t.dueAt),
          recordId: t.recordId,
          number: numbers.get(t.recordId) ?? null,
          link: recordLink(t.recordType, t.recordId),
        })),
      };
    });
  }

  /** Team members: active users holding a capability some workload source names, each once. */
  private async members(tx: Tx): Promise<UserRef[]> {
    const byId = new Map<string, UserRef>();
    for (const key of new Set(this.sources.map((s) => s.workerCapability)))
      for (const u of await this.users.withCapability(tx, key)) if (!byId.has(u.id)) byId.set(u.id, u);
    return [...byId.values()].sort((a, b) => a.displayName.localeCompare(b.displayName));
  }

  private async gather(tx: Tx, ids: readonly string[]) {
    if (!ids.length) return { items: [], timers: [], pending: new Map<string, number>() };
    // One transaction, one connection: the sources run one after another.
    const items: WorkloadItem[] = [];
    for (const source of this.sources) items.push(...(await source.openFor(tx, ids)));
    const timers: TimerRow[] = await tx.db
      .select({
        id: timer.id,
        recordType: timer.recordType,
        recordId: timer.recordId,
        label: timer.label,
        dueAt: timer.dueAt,
        owner: timer.ownerUserId,
      })
      .from(timer)
      .where(and(inArray(timer.ownerUserId, [...ids]), inArray(timer.status, ['open', 'overdue'])))
      .orderBy(asc(timer.dueAt))
      .then((rows) => rows.map((r) => ({ ...r, owner: r.owner ?? '' })));
    const waiting = await tx.db
      .select({ userId: approvalRequest.submittedBy, n: count() })
      .from(approvalRequest)
      .where(and(inArray(approvalRequest.submittedBy, [...ids]), eq(approvalRequest.status, 'pending')))
      .groupBy(approvalRequest.submittedBy);
    return { items, timers, pending: new Map(waiting.map((w) => [w.userId, Number(w.n)])) };
  }

  private row(
    m: UserRef,
    items: readonly WorkloadItem[],
    timers: readonly TimerRow[],
    pending: ReadonlyMap<string, number>,
    config: WorkloadConfig,
    now: Date,
  ): WorkerLoad {
    const own = items.filter((i) => i.userId === m.id);
    const counts: Record<string, number> = {};
    const bySubKind: Record<string, Record<string, number>> = {};
    for (const i of own) {
      tally(counts, i.kind);
      tally((bySubKind[i.kind] ??= {}), i.subKind ?? 'unknown');
    }
    const states = timers
      .filter((t) => t.owner === m.id)
      .map((t) => dueState(t.dueAt, now, config.dueSoonDays));
    const score = roundScore(own.reduce((sum, i) => sum + weightOf(config, i.kind, i.subKind), 0));
    const standard = standardOf(config, m.roleKeys ?? []);
    const status = standardStatus(score, standard, config.nearPercent);
    return {
      userId: m.id,
      displayName: m.displayName,
      roles: m.roles ?? [],
      unit: m.unit ?? null,
      counts,
      bySubKind,
      openItems: own.length,
      overdue: states.filter((s) => s === 'overdue').length,
      dueSoon: states.filter((s) => s === 'due-soon').length,
      pendingApprovals: pending.get(m.id) ?? 0,
      score,
      standard,
      percentOfStandard: standard === null ? null : Math.round((score / standard) * 100),
      status,
      statusLabel: STANDARD_LABEL[status],
    };
  }

  /** The three workload tables; a tenant on an older release has none and gets the neutral defaults. */
  private async config(tx: Tx): Promise<WorkloadConfig> {
    const table = (key: string): Promise<DecisionTable | null> =>
      this.defs.rule(tx, key).catch((err: unknown) => {
        if (err instanceof NotFoundError) return null;
        throw err;
      });
    const settings = await table('work.workload-settings');
    const setting = (key: string, fallback: number) => {
      const value = settings ? evaluate(settings, { setting: key }).outputs[0]?.['value'] : undefined;
      return typeof value === 'number' && value >= 0 ? value : fallback;
    };
    return {
      weights: await table('work.workload-weights'),
      standards: await table('work.caseload-standards'),
      dueSoonDays: setting('due-soon-days', DEFAULT_DUE_SOON_DAYS),
      nearPercent: setting('near-percent', DEFAULT_NEAR_PERCENT),
    };
  }
}

/** A unit and every unit below it. */
function subtree(units: readonly OrgUnitView[], rootId: string): Set<string> {
  const ids = new Set([rootId]);
  for (let grew = true; grew;) {
    grew = false;
    for (const u of units)
      if (u.parentId && ids.has(u.parentId) && !ids.has(u.id)) {
        ids.add(u.id);
        grew = true;
      }
  }
  return ids;
}
