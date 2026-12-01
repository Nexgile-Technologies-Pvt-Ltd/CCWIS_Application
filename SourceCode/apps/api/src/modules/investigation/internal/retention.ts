import { calendarDateIn } from '@ccwis/contracts';
import { allegationAppeal, allegationFinding } from '@ccwis/db';
import { and, eq } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { IntakeReader, ReportFacts } from '../../intake/intake.api.js';
import type { TenantCalendar } from '../../platform/platform.api.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';
import { findings, type InvestigationRow } from './investigation.store.js';

/** Worst finding first (the case's disposition is the worst finding still on the record). */
export const FINDING_ORDER = ['indicated', 'unsubstantiated', 'ruled-out'];

export interface RetentionInput {
  readonly allegationId: string;
  /** The person who stands as the alleged maltreator (an unnamed person card after expungement). */
  readonly maltreator: string;
  readonly years: number;
}

export interface RetentionDates {
  readonly byAllegation: ReadonlyMap<string, string>;
  /** The latest date: when the whole record is due (null when there is nothing to retain). */
  readonly caseDate: string | null;
  readonly years: number;
}

/** `YYYY-MM-DD` plus whole years (as the record-keeping policy counts them). */
export const plusYears = (on: string, years: number): string =>
  `${Number(on.slice(0, 4)) + years}${on.slice(4)}`;

/**
 * Increment 172 (CJAMS SuperUserExpungement TC002): retention runs per alleged maltreator. Each of a
 * maltreator's allegations is kept as long as that maltreator's most serious finding requires (a
 * ruled-out allegation of a maltreator with an indicated one stays), from the date the report was
 * received (FD01 "Automatic Expungement"). Pure.
 */
export function retentionByMaltreator(received: string, rows: readonly RetentionInput[]): RetentionDates {
  const longest = new Map<string, number>();
  for (const r of rows) longest.set(r.maltreator, Math.max(longest.get(r.maltreator) ?? 0, r.years));
  const byAllegation = new Map(
    rows.map((r) => [r.allegationId, plusYears(received, longest.get(r.maltreator)!)]),
  );
  const years = Math.max(0, ...longest.values());
  return { byAllegation, caseDate: rows.length ? plusYears(received, years) : null, years };
}

export interface RetentionDeps {
  readonly defs: DefinitionReader;
  readonly intake: IntakeReader;
  readonly calendar: TenantCalendar;
}

/**
 * Works out and stores each allegation's retention date and returns the case's date and rule
 * reference, and the disposition: the worst finding not yet expunged (expunged allegations keep the
 * date they had).
 */
export async function refreshRetention(
  tx: Tx,
  deps: RetentionDeps,
  row: InvestigationRow,
): Promise<{ eligible: string | null; ref: string | null; disposition: string }> {
  const facts = await deps.intake.facts(tx, row.reportId);
  const byParticipant = new Map(facts.participants.map((p) => [p.id, p.personId]));
  const unnamed = new Map(
    (
      await tx.db
        .select({ allegationId: allegationAppeal.allegationId, unnamed: allegationAppeal.unnamedPersonId })
        .from(allegationAppeal)
        .where(eq(allegationAppeal.investigationId, row.id))
    ).map((a) => [a.allegationId, a.unnamed]),
  );
  const all = await findings(tx, row.id);
  const live = all.filter((f) => !f.expungedAt);
  const inputs: RetentionInput[] = [];
  for (const f of live) {
    const allegation = facts.allegations.find((a) => a.id === f.allegationId);
    const maltreator =
      unnamed.get(f.allegationId) ??
      byParticipant.get(allegation?.maltreatorParticipantId ?? '') ??
      f.allegationId;
    const decided = await deps.defs.decide(tx, 'cps-ir.expungement-period', { disposition: f.finding });
    inputs.push({
      allegationId: f.allegationId,
      maltreator,
      years: Number(decided.outputs[0]?.['years'] ?? 0),
    });
  }
  const received = calendarDateIn(facts.receivedAt, await deps.calendar.timeZone(tx));
  const dates = retentionByMaltreator(received, inputs);
  for (const [allegationId, on] of dates.byAllegation)
    await tx.db
      .update(allegationFinding)
      .set({ expungementEligibleOn: on })
      .where(
        and(eq(allegationFinding.investigationId, row.id), eq(allegationFinding.allegationId, allegationId)),
      );
  const kept = all.map((f) => f.expungementEligibleOn).filter((d): d is string => Boolean(d));
  const eligible = dates.caseDate ?? (kept.sort().at(-1) || row.expungementEligibleOn);
  const findingsLeft = live.map((f) => f.finding);
  return {
    eligible,
    ref: dates.caseDate ? `cps-ir.expungement-period@${dates.years}y` : row.expungementRuleRef,
    disposition: FINDING_ORDER.find((o) => findingsLeft.includes(o)) ?? row.disposition ?? 'ruled-out',
  };
}

/** Increment 191: one live allegation's own retention date and the maltreator it is kept for. */
export interface AllegationRetention {
  readonly allegationId: string;
  readonly maltreatorPersonId: string | null;
  readonly retentionOn: string;
}

/** One alleged maltreator's retention: the date their allegations are due, and whether it has passed. */
export interface MaltreatorRetention {
  readonly personId: string | null;
  readonly retentionOn: string;
  readonly allegationIds: readonly string[];
  readonly due: boolean;
}

/**
 * Increment 191 (APX-21): each live allegation's own retention date — never later than the case's
 * (records completed before increment 172 have only the case's date) — with its maltreator (the
 * unnamed person card when a court order replaced them).
 */
export async function allegationRetention(
  tx: Tx,
  facts: Pick<ReportFacts, 'allegations' | 'participants'>,
  row: Pick<InvestigationRow, 'id'>,
  caseDate: string,
): Promise<AllegationRetention[]> {
  const byParticipant = new Map(facts.participants.map((p) => [p.id, p.personId]));
  const appeals = await tx.db
    .select({
      allegationId: allegationAppeal.allegationId,
      unnamed: allegationAppeal.unnamedPersonId,
      removed: allegationAppeal.maltreatorRemoved,
    })
    .from(allegationAppeal)
    .where(eq(allegationAppeal.investigationId, row.id));
  return (await findings(tx, row.id))
    .filter((f) => !f.expungedAt)
    .map((f) => {
      const appeal = appeals.find((a) => a.allegationId === f.allegationId);
      const allegation = facts.allegations.find((a) => a.id === f.allegationId);
      const maltreatorPersonId = appeal?.removed
        ? null
        : (appeal?.unnamed ?? byParticipant.get(allegation?.maltreatorParticipantId ?? '') ?? null);
      const own = f.expungementEligibleOn ?? caseDate;
      return {
        allegationId: f.allegationId,
        maltreatorPersonId,
        retentionOn: own < caseDate ? own : caseDate,
      };
    });
}

/** The allegations grouped by maltreator, each with its latest date and whether that date has passed. */
export function retentionByPerson(
  rows: readonly AllegationRetention[],
  today: string,
): MaltreatorRetention[] {
  const groups = new Map<string | null, AllegationRetention[]>();
  for (const r of rows) groups.set(r.maltreatorPersonId, [...(groups.get(r.maltreatorPersonId) ?? []), r]);
  return [...groups].map(([personId, list]) => {
    const retentionOn = list
      .map((r) => r.retentionOn)
      .sort()
      .at(-1)!;
    return {
      personId,
      retentionOn,
      allegationIds: list.map((r) => r.allegationId),
      due: retentionOn <= today,
    };
  });
}
