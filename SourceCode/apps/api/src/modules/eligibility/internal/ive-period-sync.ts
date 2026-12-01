import { iveDetermination } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, gt, inArray } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { type RemovalFacts, SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import {
  addHours,
  DEFINITION_READER,
  type DefinitionReader,
  TIMERS,
  type Timers,
} from '../../workflow/workflow.api.js';
import { IVE_RECORD, IVE_TABLES, IVE_WORKFLOW } from '../eligibility.api.js';
import { birthdayAt, redeterminationDue, reviewPeriods } from './ive-periods.js';

export const REDETERMINATION_KEY = 'ive-redetermination';
export const TIMER_KEY = 'ive-initial-determination';
/** 60 days from the physical removal (FD 11 timer). */
const INITIAL_DAYS = 60;
type Row = typeof iveDetermination.$inferSelect;
const OPEN = ['to-be-assigned', 'in-progress', 'returned'];

/**
 * Review periods of a IV-E foster care episode (FD 11 img38; increment 170). Once the initial
 * determination is approved every period up to the current one is listed (missed ones too), each
 * with its redetermination due the configured days after the period END. When the child exits care,
 * the period holding the exit ends on the exit date and later periods are withdrawn (FD 11 episode
 * end); with `ive.settings` episode-end `automatic`, open redeterminations are closed instead.
 */
@Injectable()
export class IvePeriodSync {
  constructor(
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(TIMERS) private readonly timers: Timers,
  ) {}

  private async setting(tx: Tx, key: string, fallback: string) {
    return String(
      (await this.defs.decide(tx, IVE_TABLES.settings, { setting: key })).outputs[0]?.['value'] ?? fallback,
    );
  }

  /**
   * The foster care determination opens "to be assigned" (FD 11) once the child is removed and placed
   * (increment 188, IVE-FC-1; `ive.settings` episode-start): called on the removal approval and on
   * each placement approval, it opens the episode once, when both are approved.
   */
  async open(tx: Tx, facts: RemovalFacts): Promise<void> {
    if (!['in-care', 'exit-requested'].includes(facts.status)) return;
    const start = await this.setting(tx, 'episode-start', 'removal-and-placement');
    if (start !== 'removal' && !facts.placements.length) return;
    const { definition, version } = await this.defs.currentWorkflow(tx, IVE_WORKFLOW);
    const [row] = await tx.db
      .insert(iveDetermination)
      .values({
        agencyId: tx.actor.agencyId,
        caseId: facts.caseId,
        removalEpisodeId: facts.removalId,
        childPersonId: facts.childPersonId,
        type: 'foster-care',
        status: definition.initial,
        workflowVersion: version,
        createdBy: tx.actor.userId,
        updatedBy: tx.actor.userId,
      })
      .onConflictDoNothing()
      .returning();
    if (!row) return;
    const [child] = await this.persons.summaries(tx, [facts.childPersonId]);
    await this.timers.start(tx, {
      recordType: IVE_RECORD,
      recordId: row.id,
      key: TIMER_KEY,
      label: `IV-E initial determination · ${child ? `${child.givenName} ${child.familyName}` : 'child'} · ${facts.caseNumber}`,
      dueAt: addHours(facts.removedAt, INITIAL_DAYS * 24),
    });
    await tx.audit({
      action: 'eligibility.ive-opened',
      entityType: IVE_RECORD,
      entityId: row.id,
      after: { removalId: facts.removalId },
    });
  }

  /** Lists the episode's review periods up to today (or the exit); returns how many were added. */
  async sync(tx: Tx, removalEpisodeId: string, type = 'foster-care'): Promise<number> {
    const rows = await tx.db
      .select()
      .from(iveDetermination)
      .where(and(eq(iveDetermination.removalEpisodeId, removalEpisodeId), eq(iveDetermination.type, type)));
    const initial = rows.find((r) => r.periodNo === 0);
    if (!initial || initial.status !== 'approved') return 0;
    const facts = await this.cases.removalFacts(tx, removalEpisodeId);
    const tz = await this.calendar.timeZone(tx);
    const day = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(d);
    const removedOn = day(facts.removedAt);
    const exitOn = facts.exitAt ? day(facts.exitAt) : null;
    const kind = facts.manner === 'voluntary' ? 'voluntary' : 'court-ordered';
    const first = Number(
      (await this.defs.decide(tx, IVE_TABLES.reviewPeriods, { removalKind: kind })).outputs[0]?.[
        'firstPeriodDays'
      ] ?? 0,
    );
    const dueDays = Number(
      (await this.defs.decide(tx, IVE_TABLES.parameters, { parameter: 'redetermination-due-days' }))
        .outputs[0]?.['value'] ?? 30,
    );
    const [child] = await this.persons.summaries(tx, [initial.childPersonId]);
    const periods = reviewPeriods(
      removedOn,
      exitOn,
      await this.calendar.today(tx),
      first,
      await this.splitOn(tx, child?.birthDate ?? null),
    );
    const latest = [...rows].sort((a, b) => b.periodNo - a.periodNo)[0]!;
    const { version } = await this.defs.currentWorkflow(tx, IVE_WORKFLOW);
    let added = 0;
    for (const p of periods) {
      const existing = rows.find((r) => r.periodNo === p.periodNo);
      if (existing) {
        // The exit shortens the period that holds it (FD 11 "02/25/2025 - 09/23/2025"); increment
        // 191: so does the age-limit birthday, and the period after it starts on the birthday.
        const moved = existing.periodEnd !== p.end || existing.periodStart !== p.start;
        if (moved && OPEN.includes(existing.status)) {
          await tx.db
            .update(iveDetermination)
            .set({
              periodStart: p.start,
              periodEnd: p.end,
              version: existing.version + 1,
              updatedBy: tx.actor.userId,
              updatedAt: tx.now,
            })
            .where(eq(iveDetermination.id, existing.id));
          if (existing.periodEnd !== p.end && existing.periodNo > 0)
            await this.timers.reschedule(
              tx,
              existing.id,
              REDETERMINATION_KEY,
              redeterminationDue(p.end, dueDays),
              'ive.parameters/redetermination-due-days',
            );
          await tx.audit({
            action: 'eligibility.ive-period-changed',
            entityType: IVE_RECORD,
            entityId: existing.id,
            before: { periodStart: existing.periodStart, periodEnd: existing.periodEnd },
            after: { periodStart: p.start, periodEnd: p.end },
          });
        }
        continue;
      }
      const [next] = await tx.db
        .insert(iveDetermination)
        .values({
          agencyId: tx.actor.agencyId,
          caseId: initial.caseId,
          removalEpisodeId,
          childPersonId: initial.childPersonId,
          type,
          periodNo: p.periodNo,
          periodStart: p.start,
          periodEnd: p.end,
          status: latest.specialistId ? 'in-progress' : 'to-be-assigned',
          workflowVersion: version,
          specialistId: latest.specialistId,
          supervisorId: latest.supervisorId,
          createdBy: tx.actor.userId,
          updatedBy: tx.actor.userId,
        })
        .onConflictDoNothing()
        .returning();
      if (!next) continue;
      added++;
      await this.timers.start(tx, {
        recordType: IVE_RECORD,
        recordId: next.id,
        key: REDETERMINATION_KEY,
        label: `IV-E redetermination ${p.periodNo} · ${child ? `${child.givenName} ${child.familyName}` : 'child'} · ${facts.caseNumber}`,
        dueAt: redeterminationDue(p.end, dueDays),
        ...(latest.specialistId ? { ownerUserId: latest.specialistId } : {}),
      });
      await tx.audit({
        action: 'eligibility.ive-period-opened',
        entityType: IVE_RECORD,
        entityId: next.id,
        after: { periodNo: p.periodNo, periodStart: p.start, periodEnd: p.end },
      });
    }
    return added;
  }

  /**
   * Increment 191 (S3-MX "18 birthday"; IVE-FC-79): the day the child reaches the age limit
   * (`ive.parameters` age-limit), at which the review period is split, unless `ive.settings`
   * age-limit-period is `annual` (no split; the age is read at the start of each annual period).
   */
  private async splitOn(tx: Tx, birthDate: string | null): Promise<string | null> {
    if (!birthDate || (await this.setting(tx, 'age-limit-period', 'split')) !== 'split') return null;
    const limit = Number(
      (await this.defs.decide(tx, IVE_TABLES.parameters, { parameter: 'age-limit' })).outputs[0]?.['value'] ??
        18,
    );
    return birthdayAt(birthDate, limit);
  }

  /** The child's exit from care (FD 11 episode end). */
  async episodeEnded(tx: Tx, facts: RemovalFacts): Promise<void> {
    const automatic = (await this.setting(tx, 'episode-end', 'manual')) === 'automatic';
    if (!automatic) {
      await this.sync(tx, facts.removalId);
      const exitOn = facts.exitAt
        ? new Intl.DateTimeFormat('en-CA', { timeZone: await this.calendar.timeZone(tx) }).format(
            facts.exitAt,
          )
        : null;
      if (!exitOn) return;
      // Later periods disappear: withdrawn unless already approved.
      const later = await tx.db
        .select()
        .from(iveDetermination)
        .where(
          and(
            eq(iveDetermination.removalEpisodeId, facts.removalId),
            gt(iveDetermination.periodStart, exitOn),
            inArray(iveDetermination.status, OPEN),
          ),
        );
      await this.close(tx, later, 'Withdrawn: the period starts after the child exited care.');
      return;
    }
    const open = await tx.db
      .select()
      .from(iveDetermination)
      .where(
        and(eq(iveDetermination.removalEpisodeId, facts.removalId), inArray(iveDetermination.status, OPEN)),
      );
    await this.close(
      tx,
      open.filter((r) => r.periodNo > 0),
      'Episode ended: the child exited care.',
    );
  }

  private async close(tx: Tx, rows: readonly Row[], note: string): Promise<void> {
    for (const row of rows) {
      await tx.db
        .update(iveDetermination)
        .set({
          status: 'ended',
          decisionNote: note,
          version: row.version + 1,
          updatedBy: tx.actor.userId,
          updatedAt: tx.now,
        })
        .where(eq(iveDetermination.id, row.id));
      await this.timers.cancelAll(tx, row.id);
      await tx.audit({
        action: 'eligibility.ive-episode-ended',
        entityType: IVE_RECORD,
        entityId: row.id,
        after: { periodNo: row.periodNo, note },
      });
    }
  }
}
