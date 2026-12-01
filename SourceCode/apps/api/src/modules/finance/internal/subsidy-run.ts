import { subsidyAgreement, subsidyPayment, subsidyRatePeriod, subsidySuspension } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, isNotNull, ne } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { SUBSIDY_IVE_ELIGIBILITY, type SubsidyIveEligibility } from '../../eligibility/eligibility.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import {
  DEFINITION_READER,
  type DefinitionReader,
  NUMBERING,
  type Numbering,
} from '../../workflow/workflow.api.js';
import { addDays, daysInclusive, monthBounds } from './months.js';
import { readAgreementType, readSubsidyParameters } from './subsidy-parameters.js';
import {
  agreementEndOn,
  dailyRateCents,
  effectiveAgreementEnd,
  monthAmountCents,
  type SubsidyParameters,
  suspendedOn,
  type SuspensionLike,
} from './subsidy-rates.js';

/**
 * Increment 273 (ADR-014; ADP4-39, the payment side of GAP3-10…3-21 and ADP3-35…3-42): the monthly
 * payment run of guardianship and adoption subsidies, built from APPROVED rate periods of approved
 * agreements. Money is integer cents; dates are agency calendar dates.
 */

/** An agreement as the run reads it. */
export interface RunAgreementTerms {
  readonly startOn: string | null;
  /** The end in force: the end date (the birthday at the end age), or an approved extension's end. */
  readonly endOn: string | null;
  /** When the agreement was ended (status `ended`): nothing after it is paid. */
  readonly endedOn: string | null;
}

/** A rate period as the run reads it: only the approved end (`approved_end_on`) counts. */
export interface RunRatePeriod {
  readonly id: string;
  readonly providerRefId: string | null;
  readonly beginOn: string;
  /** Set on every approval; a period never approved has none and pays nothing (Q11 for rates). */
  readonly approvedEndOn: string | null;
  readonly monthlyCents: number;
}

/** One payment line of a month: the part one rate period pays. */
export interface SubsidyMonthLine {
  readonly ratePeriodId: string;
  readonly providerRefId: string | null;
  /** First and last payable day of the line. */
  readonly serviceFrom: string;
  readonly serviceTo: string;
  /** Payable days (approved suspension days not counted). */
  readonly days: number;
  readonly monthlyCents: number;
  readonly dailyRateCents: number;
  readonly amountCents: number;
}

/** A line already paid (in a run that is not cancelled) for the same agreement and month. */
export interface PaidLine {
  readonly ratePeriodId: string;
  readonly amountCents: number;
}

const later = (a: string, b: string) => (a > b ? a : b);
const earlier = (a: string, b: string) => (a < b ? a : b);

/**
 * The lines one agreement's month pays (Q9, Q11, increment 273). Pure: no database, no clock.
 *
 * - A day is payable when it falls inside an approved rate period (begin to approved end), inside the
 *   agreement (start to the end in force and, when ended, the end date), and no APPROVED suspension
 *   covers it (a suspension waiting for the supervisor does not stop payment, Q11).
 * - A whole month (every day payable) at one monthly amount pays the monthly amount, also when two
 *   rate periods with the same amount share the month (a period renewed mid-month); the lines split
 *   it and the last line takes the remainder. Otherwise each line pays daily rate × its payable days,
 *   daily rate = monthly × 12 / 365 rounded half up (never more than its monthly amount).
 * - Idempotent: rate periods with a paid line in `paid` are not paid again. A line added to a month
 *   that is now whole at one amount takes what is left of the monthly amount after the paid lines.
 */
export function subsidyMonthLines(
  input: {
    readonly month: string;
    readonly agreement: RunAgreementTerms;
    readonly periods: readonly RunRatePeriod[];
    readonly suspensions: readonly SuspensionLike[];
    readonly paid?: readonly PaidLine[];
  },
  p: Pick<SubsidyParameters, 'monthsPerYear' | 'daysPerYear' | 'partialMonthsOnly'>,
): SubsidyMonthLine[] {
  const { first, last } = monthBounds(input.month);
  const daysInMonth = daysInclusive(first, last);
  const a = input.agreement;
  if (!a.startOn) return [];
  let agreementTo = last;
  if (a.endOn) agreementTo = earlier(agreementTo, a.endOn);
  if (a.endedOn) agreementTo = earlier(agreementTo, a.endedOn);
  const from0 = later(first, a.startOn);
  if (from0 > agreementTo) return [];

  const taken = new Set<string>();
  const segments: Omit<SubsidyMonthLine, 'amountCents'>[] = [];
  const periods = input.periods
    .filter((r) => r.approvedEndOn !== null)
    .slice()
    .sort((x, y) => x.beginOn.localeCompare(y.beginOn));
  for (const r of periods) {
    const from = later(from0, r.beginOn);
    const to = earlier(agreementTo, r.approvedEndOn!);
    if (from > to) continue;
    const payable: string[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) {
      // Rate periods may not overlap (increment 275 refuses it); a day is paid once all the same.
      if (taken.has(d) || suspendedOn(d, input.suspensions)) continue;
      taken.add(d);
      payable.push(d);
    }
    if (!payable.length) continue;
    segments.push({
      ratePeriodId: r.id,
      providerRefId: r.providerRefId,
      serviceFrom: payable[0]!,
      serviceTo: payable.at(-1)!,
      days: payable.length,
      monthlyCents: r.monthlyCents,
      dailyRateCents: dailyRateCents(r.monthlyCents, p),
    });
  }
  if (!segments.length) return [];

  const byDays = segments.map((s) => ({
    ...s,
    amountCents: monthAmountCents({ monthlyCents: s.monthlyCents, payableDays: s.days, daysInMonth }, p),
  }));
  const paid = new Map((input.paid ?? []).map((l) => [l.ratePeriodId, l.amountCents]));
  const open = byDays.filter((s) => !paid.has(s.ratePeriodId));
  const monthly = segments[0]!.monthlyCents;
  const whole =
    p.partialMonthsOnly &&
    segments.length > 1 &&
    segments.reduce((n, s) => n + s.days, 0) === daysInMonth &&
    segments.every((s) => s.monthlyCents === monthly);
  if (!whole || !open.length) return open.filter((s) => s.amountCents > 0);
  // A whole month at one amount: the lines share the monthly amount; the last open line takes the rest
  // (more than its days × daily rate in a month shorter than 365 / 12 days, less in a longer one).
  const paidCents = [...paid.values()].reduce((n, c) => n + c, 0);
  const before = open.slice(0, -1).reduce((n, s) => n + s.amountCents, 0);
  const lastLine = open.at(-1)!;
  const rest = Math.max(0, monthly - paidCents - before);
  return [...open.slice(0, -1), { ...lastLine, amountCents: rest }].filter((s) => s.amountCents > 0);
}

/**
 * Q8: Title IV-E only when the agreement type is a Title IV-E type (`finance.subsidy-agreement-type`)
 * and an approved, eligible IV-E determination covers the month; otherwise the state pays.
 */
export function subsidyFundingSource(typeIsTitleIvE: boolean, iveEligible: boolean): 'title-iv-e' | 'state' {
  return typeIsTitleIvE && iveEligible ? 'title-iv-e' : 'state';
}

/**
 * The subsidy payment run (increment 273), built into a `subsidy` payment run and approved by the
 * fiscal supervisor with it (the only guardianship and adoption payment run since increment 285).
 * A rate period's month is paid once (the partial unique index on `subsidy_payment`).
 */
@Injectable()
export class SubsidyPayments {
  constructor(
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(SUBSIDY_IVE_ELIGIBILITY) private readonly ive: SubsidyIveEligibility,
    @Inject(NUMBERING) private readonly numbering: Numbering,
  ) {}

  async build(
    tx: Tx,
    runId: string,
    month: string,
  ): Promise<{ count: number; total: number; ive: number; skipped: number }> {
    const { first, last } = monthBounds(month);
    const agreements = (
      await tx.db
        .select()
        .from(subsidyAgreement)
        .where(inArray(subsidyAgreement.status, ['approved', 'ended']))
    ).filter((a) => a.startOn && a.startOn <= last && !a.medicalOnly && (!a.endedOn || a.endedOn >= first));
    const out = { count: 0, total: 0, ive: 0, skipped: 0 };
    if (!agreements.length) return out;
    // Read only when there is something to pay (a tenant not yet provisioned with the 271 decision tables has no agreements).
    const params = await readSubsidyParameters(this.defs, tx);
    const ids = agreements.map((a) => a.id);
    const periods = await tx.db
      .select()
      .from(subsidyRatePeriod)
      .where(and(inArray(subsidyRatePeriod.agreementId, ids), isNotNull(subsidyRatePeriod.approvedEndOn)));
    const suspensions = await tx.db
      .select()
      .from(subsidySuspension)
      .where(and(inArray(subsidySuspension.agreementId, ids), isNotNull(subsidySuspension.approvedFromOn)));
    const paid = await tx.db
      .select({
        agreementId: subsidyPayment.agreementId,
        ratePeriodId: subsidyPayment.ratePeriodId,
        amountCents: subsidyPayment.amountCents,
      })
      .from(subsidyPayment)
      .where(and(eq(subsidyPayment.periodMonth, first), ne(subsidyPayment.status, 'cancelled')));
    const births = new Map(
      (await this.persons.summaries(tx, [...new Set(agreements.map((a) => a.childPersonId))])).map((c) => [
        c.id,
        c.birthDate,
      ]),
    );
    const eligible = await this.ive.eligibleAgreements(
      tx,
      agreements.map((a) => ({
        agreementId: a.id,
        childPersonId: a.childPersonId,
        program: a.program,
        iveDeterminationId: a.iveDeterminationId,
      })),
      month,
    );
    const types = new Map<string, Awaited<ReturnType<typeof readAgreementType>>>();
    for (const a of agreements) {
      const typeKey = a.agreementType ?? '';
      if (!types.has(typeKey))
        types.set(typeKey, typeKey ? await readAgreementType(this.defs, tx, typeKey) : null);
      const type = types.get(typeKey) ?? null;
      // A type that does not pay monthly (finance.subsidy-agreement-type) has no monthly payment.
      if (type && !type.paysMonthly) continue;
      const birth = births.get(a.childPersonId) ?? null;
      // The age rule: the end date is the birthday at the end age; set from the birth date if missing.
      const endOn = effectiveAgreementEnd(a) ?? (birth ? agreementEndOn(birth, params) : null);
      const lines = subsidyMonthLines(
        {
          month,
          agreement: { startOn: a.startOn, endOn, endedOn: a.endedOn },
          periods: periods.filter((r) => r.agreementId === a.id),
          suspensions: suspensions.filter((s) => s.agreementId === a.id),
          paid: paid.filter((x) => x.agreementId === a.id),
        },
        params,
      );
      const fundingSource = subsidyFundingSource(type?.titleIvE ?? false, eligible.has(a.id));
      for (const line of lines) {
        const payee = line.providerRefId ?? a.provider1RefId;
        if (!payee) {
          out.skipped += 1;
          continue;
        }
        await tx.db.insert(subsidyPayment).values({
          agencyId: tx.actor.agencyId,
          runId,
          agreementId: a.id,
          ratePeriodId: line.ratePeriodId,
          caseId: a.caseId,
          childPersonId: a.childPersonId,
          program: a.program,
          providerRefId: payee,
          periodMonth: first,
          serviceFrom: line.serviceFrom,
          serviceTo: line.serviceTo,
          days: line.days,
          monthlyCents: line.monthlyCents,
          dailyRateCents: line.dailyRateCents,
          amountCents: line.amountCents,
          fundingSource,
          status: 'draft',
          createdBy: tx.actor.userId,
          updatedBy: tx.actor.userId,
        });
        out.count += 1;
        out.total += line.amountCents;
        if (fundingSource === 'title-iv-e') out.ive += line.amountCents;
      }
    }
    await this.number(tx, runId);
    return out;
  }

  /** Increment 186's numbering: one Payment ID per payee in the run, a Payment Detail ID per line. */
  private async number(tx: Tx, runId: string): Promise<void> {
    const lines = await tx.db
      .select({ id: subsidyPayment.id, providerRefId: subsidyPayment.providerRefId })
      .from(subsidyPayment)
      .where(eq(subsidyPayment.runId, runId))
      .orderBy(asc(subsidyPayment.providerRefId), asc(subsidyPayment.serviceFrom));
    const numbers = new Map<string, string>();
    for (const line of lines) {
      let number = numbers.get(line.providerRefId);
      if (!number) {
        number = await this.numbering.next(tx, 'payment');
        numbers.set(line.providerRefId, number);
      }
      await tx.db
        .update(subsidyPayment)
        .set({ paymentNumber: number, detailNumber: await this.numbering.next(tx, 'payment-detail') })
        .where(eq(subsidyPayment.id, line.id));
    }
  }

  async setStatus(tx: Tx, runId: string, status: 'approved' | 'cancelled'): Promise<void> {
    await tx.db
      .update(subsidyPayment)
      .set({ status, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(eq(subsidyPayment.runId, runId));
  }

  forRun(tx: Tx, runId: string) {
    return tx.db
      .select()
      .from(subsidyPayment)
      .where(eq(subsidyPayment.runId, runId))
      .orderBy(asc(subsidyPayment.paymentNumber), asc(subsidyPayment.serviceFrom));
  }
}
