import { NotFoundError, ValidationError } from '@ccwis/contracts';
import { safetyCheck, safetyEmergency, safetyLocation } from '@ccwis/db';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, asc, count, eq, isNull, lte } from 'drizzle-orm';
import { z } from 'zod';
import type { FieldCaseKind, FieldCommit, FieldRecord } from '../../../common/field-work.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { NOTIFIER, type Notifier } from '../../notify/notify.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { Briefcase, RECORD_TYPE } from './briefcase.js';
import { type Envelope, parseOrRefuse } from './command-envelope.js';

const Instant = z.string().datetime({ offset: true });
const Point = z.object({
  time: Instant,
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracy: z.number().min(0).nullable(),
});
/** Positions in one command at most (the app sends at most 50). */
const MAX_POINTS = 500;
/** Positions this close to a visit's check-in or check-out still belong to it (device clock drift). */
const VISIT_MARGIN_MS = 60_000;

/** The command payloads (API contract §8.2, safety payloads). */
const CheckIn = z.object({
  caseKind: z.enum(['cps', 'service']),
  caseId: z.string().uuid(),
  checkedInAt: Instant,
  expectedEndAt: Instant,
  locationConsent: z.boolean().optional(),
});
const CheckOut = z.object({ checkedOutAt: Instant });
const Track = z.discriminatedUnion('reason', [
  z.object({
    reason: z.literal('tracking'),
    activityId: z.string().uuid(),
    points: z.array(Point).max(MAX_POINTS),
  }),
  z.object({
    reason: z.literal('emergency'),
    emergencyId: z.string().uuid(),
    activityId: z.string().uuid().nullable().optional(),
    called: z.enum(['911', 'supervisor']).nullable().optional(),
    points: z.array(Point).max(MAX_POINTS),
  }),
]);
type Tracking = Extract<z.infer<typeof Track>, { reason: 'tracking' }>;
type Emergency = Extract<z.infer<typeof Track>, { reason: 'emergency' }>;
type CheckRow = typeof safetyCheck.$inferSelect;
type EmergencyRow = typeof safetyEmergency.$inferSelect;

/** Who an emergency goes to: a supervisor, and the case of the visit in progress if there is one. */
interface Target {
  readonly supervisorId: string | null;
  readonly caseRef: { readonly kind: FieldCaseKind; readonly id: string } | null;
}

const CALLED: Record<string, string> = {
  '911': ' and called 911',
  supervisor: ' and called their supervisor',
};

const beforeStart = (field: string, message: string) =>
  new ValidationError(message, [{ field, code: 'BEFORE_START', message }]);

/**
 * Worker safety in the field (technical documentation §10 C14; MOB-SAFE-01..03, MOB-SEC-11): visit
 * check-ins and check-outs, positions during a visit the worker agreed to share, and the emergency
 * control. The case's supervisor is told, through CCWIS's notifications, once when a visit passes
 * its expected end with no check-out (at once if the check-in arrives already overdue, otherwise by
 * the sweep) and once per emergency. A safety command never depends on the worker's access to the
 * case: the visit happened, and the supervisor must hear about it.
 */
@Injectable()
export class WorkerSafety {
  private readonly logger = new Logger('MobileSafety');

  constructor(
    private readonly uow: UnitOfWork,
    private readonly briefcase: Briefcase,
    @Inject(NOTIFIER) private readonly notifier: Notifier,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
  ) {}

  /** safety.check-in: `recordId` is the visit's check-in id, made on the device. */
  async checkIn(
    actor: ActorContext,
    deviceId: string,
    env: Envelope,
    commit: FieldCommit,
  ): Promise<FieldRecord> {
    const id = recordIdOf(env, 'check-in');
    const p = parseOrRefuse(CheckIn, env.payload, 'The check-in is not complete.');
    const checkedInAt = new Date(p.checkedInAt);
    const expectedEndAt = new Date(p.expectedEndAt);
    if (expectedEndAt <= checkedInAt)
      throw beforeStart('expectedEndAt', 'The expected end must be after the check-in.');
    const kase = await this.briefcase.source(p.caseKind).caseSupervisor(actor, p.caseId);
    if (!kase) throw new NotFoundError('Case not found.');
    return this.uow.run(actor, async (tx) => {
      const [taken] = await tx.db
        .select({ id: safetyCheck.id })
        .from(safetyCheck)
        .where(eq(safetyCheck.id, id));
      if (taken) throw new ValidationError('A check-in with this id already exists.', []);
      const [row] = await tx.db
        .insert(safetyCheck)
        .values({
          id,
          agencyId: actor.agencyId,
          userId: actor.userId,
          deviceId,
          caseKind: p.caseKind,
          caseId: p.caseId,
          supervisorId: kase.supervisorId,
          checkedInAt,
          expectedEndAt,
          locationConsent: p.locationConsent === true,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      await tx.audit({
        action: 'mobile.safety-checked-in',
        entityType: RECORD_TYPE[p.caseKind],
        entityId: p.caseId,
        after: { checkId: id, expectedEndAt: p.expectedEndAt, locationConsent: p.locationConsent === true },
      });
      // Already past its end when it reaches CCWIS (the device was offline until now): alert at once.
      const alerted = expectedEndAt <= tx.now ? await this.alertOverdue(tx, row!) : null;
      const record: FieldRecord = { id, version: alerted === null ? 0 : 1 };
      await commit(tx, record);
      return record;
    });
  }

  /** safety.check-out: the first check-out counts; a second one changes nothing. */
  checkOut(actor: ActorContext, env: Envelope, commit: FieldCommit): Promise<FieldRecord> {
    const id = recordIdOf(env, 'check-in');
    const p = parseOrRefuse(CheckOut, env.payload, 'The check-out is not complete.');
    const at = new Date(p.checkedOutAt);
    return this.uow.run(actor, async (tx) => {
      const row = await this.ownCheck(tx, id);
      if (at < row.checkedInAt)
        throw beforeStart('checkedOutAt', 'The check-out cannot be before the check-in.');
      let version = row.version;
      if (!row.checkedOutAt) {
        version += 1;
        await tx.db
          .update(safetyCheck)
          .set({ checkedOutAt: at, version, updatedBy: actor.userId, updatedAt: tx.now })
          .where(eq(safetyCheck.id, id));
        await tx.audit({
          action: 'mobile.safety-checked-out',
          entityType: RECORD_TYPE[row.caseKind as FieldCaseKind],
          entityId: row.caseId,
          after: { checkId: id, checkedOutAt: p.checkedOutAt, overdueAlerted: row.overdueAlertedAt !== null },
        });
      }
      const record: FieldRecord = { id, version };
      await commit(tx, record);
      return record;
    });
  }

  /** location.track: positions during a visit (`tracking`) or with an emergency (`emergency`). */
  track(actor: ActorContext, deviceId: string, env: Envelope, commit: FieldCommit): Promise<FieldRecord> {
    const p = parseOrRefuse(Track, env.payload, 'The location is not complete.');
    return p.reason === 'emergency'
      ? this.emergency(actor, deviceId, env, p, commit)
      : this.tracking(actor, env, p, commit);
  }

  /**
   * The overdue sweep (SafetyWatch; MOB-SAFE-01): every open check-in past its expected end and not
   * yet alerted. The rows are locked with SKIP LOCKED, so instances sweeping at once never alert one
   * visit twice (the notification's dedupe key would refuse a second one too).
   */
  async overdue(tx: Tx, limit = 100): Promise<number> {
    const rows = await tx.db
      .select()
      .from(safetyCheck)
      .where(
        and(
          isNull(safetyCheck.checkedOutAt),
          isNull(safetyCheck.overdueAlertedAt),
          lte(safetyCheck.expectedEndAt, tx.now),
        ),
      )
      .orderBy(asc(safetyCheck.expectedEndAt))
      .limit(limit)
      .for('update', { skipLocked: true });
    for (const row of rows) await this.alertOverdue(tx, row);
    return rows.length;
  }

  /** MOB-SEC-11: positions only for a visit the worker agreed to share, and only during it. */
  private tracking(
    actor: ActorContext,
    env: Envelope,
    p: Tracking,
    commit: FieldCommit,
  ): Promise<FieldRecord> {
    if (env.recordId !== p.activityId) throw new NotFoundError('Check-in not found.');
    return this.uow.run(actor, async (tx) => {
      const check = await this.ownCheck(tx, p.activityId);
      if (!check.locationConsent)
        throw new ValidationError('Location is kept only for a visit the worker agreed to share.', [
          {
            field: 'points',
            code: 'NO_CONSENT',
            message: 'The worker did not agree to share their location for this visit.',
          },
        ]);
      const from = check.checkedInAt.getTime() - VISIT_MARGIN_MS;
      const until = (check.checkedOutAt ?? tx.now).getTime() + VISIT_MARGIN_MS;
      const kept = p.points.filter((pt) => Date.parse(pt.time) >= from && Date.parse(pt.time) <= until);
      await this.insertPoints(tx, kept, { reason: 'tracking', checkId: check.id, emergencyId: null });
      const [held] = await tx.db
        .select({ n: count() })
        .from(safetyLocation)
        .where(eq(safetyLocation.checkId, check.id));
      const record: FieldRecord = { id: check.id, version: held?.n ?? 0 };
      await commit(tx, record);
      return record;
    });
  }

  /** MOB-SAFE-02: the supervisor is told once per emergency; later commands add positions. */
  private async emergency(
    actor: ActorContext,
    deviceId: string,
    env: Envelope,
    p: Emergency,
    commit: FieldCommit,
  ): Promise<FieldRecord> {
    const id = p.emergencyId;
    if (env.recordId !== id)
      throw new ValidationError('The emergency id is not valid.', [
        { field: 'emergencyId', code: 'INVALID', message: 'The emergency id must be the command record id.' },
      ]);
    const existing = await this.uow.run(actor, async (tx) => {
      const [row] = await tx.db.select().from(safetyEmergency).where(eq(safetyEmergency.id, id));
      return row ?? null;
    });
    if (existing && existing.userId !== actor.userId) throw new NotFoundError('Emergency not found.');
    const target = existing ? null : await this.target(actor, p.activityId ?? null);
    return this.uow.run(actor, async (tx) => {
      if (target) {
        const [created] = await tx.db
          .insert(safetyEmergency)
          .values({
            id,
            agencyId: actor.agencyId,
            userId: actor.userId,
            deviceId,
            activityId: p.activityId ?? null,
            called: p.called ?? null,
            raisedAt: actor.device?.capturedAt ?? tx.now,
            supervisorId: target.supervisorId,
            createdBy: actor.userId,
            updatedBy: actor.userId,
          })
          .onConflictDoNothing()
          .returning();
        if (created) await this.alertEmergency(tx, created, target);
      }
      await this.insertPoints(tx, p.points, { reason: 'emergency', checkId: null, emergencyId: id });
      const [held] = await tx.db
        .select({ n: count() })
        .from(safetyLocation)
        .where(eq(safetyLocation.emergencyId, id));
      const record: FieldRecord = { id, version: held?.n ?? 0 };
      await commit(tx, record);
      return record;
    });
  }

  /**
   * Who hears about an emergency: the supervisor of the visit in progress (its check-in, when it has
   * reached CCWIS), otherwise the supervisor of most of the worker's open cases. CCWIS keeps a
   * supervisor per case, not per worker.
   */
  private async target(actor: ActorContext, activityId: string | null): Promise<Target> {
    if (activityId) {
      const check = await this.uow.run(actor, async (tx) => {
        const [row] = await tx.db
          .select()
          .from(safetyCheck)
          .where(and(eq(safetyCheck.id, activityId), eq(safetyCheck.userId, actor.userId)));
        return row ?? null;
      });
      if (check)
        return {
          supervisorId: check.supervisorId,
          caseRef: { kind: check.caseKind as FieldCaseKind, id: check.caseId },
        };
    }
    const ids = [
      ...(await this.briefcase.source('cps').assignedSupervisors(actor)),
      ...(await this.briefcase.source('service').assignedSupervisors(actor)),
    ];
    const tally = new Map<string, number>();
    for (const s of ids) tally.set(s, (tally.get(s) ?? 0) + 1);
    const best = [...tally.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    return { supervisorId: best, caseRef: null };
  }

  /** MOB-SAFE-01: the visit's supervisor is told, once, that its expected end passed. */
  private async alertOverdue(tx: Tx, row: CheckRow): Promise<number> {
    const kind = row.caseKind as FieldCaseKind;
    const recipients = await this.notifier.notify(tx, {
      trigger: 'mobile.safety-overdue',
      dedupeKey: `safety-overdue:${row.id}`,
      type: 'safety-overdue',
      template: 'safety-overdue',
      priority: 'urgent',
      // The supervisor when the check-in arrived, or else the case's supervisor now.
      audience: 'payload:supervisorId|assignment:supervisor',
      record: { type: RECORD_TYPE[kind], id: row.caseId },
      payload: { supervisorId: row.supervisorId },
      values: { title: await this.nameOf(tx, row.userId), time: await this.timeOf(tx, row.expectedEndAt) },
      dueAt: row.expectedEndAt,
      ruleRef: 'mobile.safety#overdue',
    });
    await tx.db
      .update(safetyCheck)
      .set({
        overdueAlertedAt: tx.now,
        version: row.version + 1,
        updatedBy: tx.actor.userId,
        updatedAt: tx.now,
      })
      .where(eq(safetyCheck.id, row.id));
    await tx.audit({
      action: 'mobile.safety-overdue-alerted',
      entityType: RECORD_TYPE[kind],
      entityId: row.caseId,
      after: { checkId: row.id, recipients },
    });
    if (!recipients) this.logger.warn(`overdue visit ${row.id}: no supervisor could be notified`);
    return recipients;
  }

  private async alertEmergency(tx: Tx, e: EmergencyRow, target: Target): Promise<void> {
    const values = {
      title: await this.nameOf(tx, e.userId),
      time: await this.timeOf(tx, e.raisedAt),
      called: e.called ? (CALLED[e.called] ?? '') : '',
    };
    const recipients = await this.notifier.notify(tx, {
      trigger: 'mobile.safety-emergency',
      dedupeKey: `safety-emergency:${e.id}`,
      type: 'safety-emergency',
      template: 'safety-emergency',
      priority: 'urgent',
      audience: target.caseRef ? 'payload:supervisorId|assignment:supervisor' : 'payload:supervisorId',
      record: target.caseRef ? { type: RECORD_TYPE[target.caseRef.kind], id: target.caseRef.id } : null,
      payload: { supervisorId: target.supervisorId },
      values,
      ruleRef: 'mobile.safety#emergency',
    });
    if (recipients)
      await tx.db
        .update(safetyEmergency)
        .set({ alertedAt: tx.now, version: e.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
        .where(eq(safetyEmergency.id, e.id));
    else this.logger.warn(`emergency ${e.id}: no supervisor could be notified`);
    await tx.audit({
      action: 'mobile.safety-emergency-raised',
      entityType: target.caseRef ? RECORD_TYPE[target.caseRef.kind] : 'mobile.safety-emergency',
      entityId: target.caseRef?.id ?? e.id,
      after: { emergencyId: e.id, called: e.called, recipients },
    });
  }

  private async insertPoints(
    tx: Tx,
    points: readonly z.infer<typeof Point>[],
    owner: { reason: 'tracking' | 'emergency'; checkId: string | null; emergencyId: string | null },
  ): Promise<void> {
    if (!points.length) return;
    await tx.db.insert(safetyLocation).values(
      points.map((pt) => ({
        agencyId: tx.actor.agencyId,
        userId: tx.actor.userId,
        checkId: owner.checkId,
        emergencyId: owner.emergencyId,
        reason: owner.reason,
        recordedAt: new Date(pt.time),
        latitude: pt.latitude,
        longitude: pt.longitude,
        accuracyM: pt.accuracy,
        createdBy: tx.actor.userId,
        updatedBy: tx.actor.userId,
      })),
    );
  }

  /** The user's own check-in; anyone else's is not found. */
  private async ownCheck(tx: Tx, id: string): Promise<CheckRow> {
    const [row] = await tx.db.select().from(safetyCheck).where(eq(safetyCheck.id, id));
    if (!row || row.userId !== tx.actor.userId) throw new NotFoundError('Check-in not found.');
    return row;
  }

  private async nameOf(tx: Tx, userId: string): Promise<string> {
    return (await this.users.names(tx, [userId]))[userId] ?? 'A worker';
  }

  /** "Dec 4, 10:30 AM" in the agency's time zone. */
  private async timeOf(tx: Tx, at: Date): Promise<string> {
    const timeZone = await this.calendar.timeZone(tx);
    return new Intl.DateTimeFormat('en-US', {
      timeZone,
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(at);
  }
}

function recordIdOf(env: Envelope, noun: string): string {
  if (!env.recordId)
    throw new ValidationError(`A ${noun} needs its id.`, [
      { field: 'recordId', code: 'REQUIRED', message: `Send the ${noun} id.` },
    ]);
  return env.recordId;
}
