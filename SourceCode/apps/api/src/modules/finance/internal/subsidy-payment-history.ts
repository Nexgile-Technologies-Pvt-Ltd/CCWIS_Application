import {
  paymentRun,
  subsidyAgreement,
  subsidyPayment,
  subsidyRatePeriod,
  subsidySuspension,
} from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, ne } from 'drizzle-orm';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { assertCanReadCase, SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { ageOn, PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { PROVIDER_DIRECTORY, type ProviderDirectory } from '../../provider/provider.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { readSubsidyParameters } from './subsidy-parameters.js';
import {
  agreementEndOn,
  dailyRateCents,
  effectiveAgreementEnd,
  type SubsidyParameters,
} from './subsidy-rates.js';
import { type PaidLine, type RunRatePeriod, subsidyMonthLines } from './subsidy-run.js';
import type { SuspensionLike } from './subsidy-rates.js';

/** The month after `YYYY-MM`. */
export function nextMonth(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

/**
 * The first month, from `fromMonth`, with something left to pay (increment 273, the case rail's "next
 * payment"): the run of that month would pay a line. Null when nothing is left (the agreement has
 * ended, or no approved rate period covers a later day). Pure.
 */
export function nextPayableMonth(
  input: {
    readonly fromMonth: string;
    readonly agreement: { startOn: string | null; endOn: string | null; endedOn: string | null };
    readonly periods: readonly RunRatePeriod[];
    readonly suspensions: readonly SuspensionLike[];
    readonly paid: readonly (PaidLine & { readonly periodMonth: string })[];
  },
  p: Pick<SubsidyParameters, 'monthsPerYear' | 'daysPerYear' | 'partialMonthsOnly'>,
): string | null {
  const ends = input.periods.flatMap((r) => (r.approvedEndOn ? [r.approvedEndOn] : [])).sort();
  const lastPeriodDay = ends.at(-1);
  if (!lastPeriodDay || !input.agreement.startOn) return null;
  let month =
    input.fromMonth < input.agreement.startOn.slice(0, 7)
      ? input.agreement.startOn.slice(0, 7)
      : input.fromMonth;
  for (let i = 0; i < 400 && `${month}-01` <= lastPeriodDay; i += 1, month = nextMonth(month)) {
    const lines = subsidyMonthLines(
      {
        month,
        agreement: input.agreement,
        periods: input.periods,
        suspensions: input.suspensions,
        paid: input.paid.filter((x) => x.periodMonth.slice(0, 7) === month),
      },
      p,
    );
    if (lines.length) return month;
  }
  return null;
}

/**
 * Increment 273 (ADP4-39): the case's guardianship and adoption subsidy payments (the "Payments" tab:
 * Payment ID, Payment Detail ID, date, type, status, service start and end, amount) and, per
 * agreement, what the right rail shows from real data: the last payment, the next payment month, the
 * rate in force today and the suspension status. Read by whoever may read the case.
 */
@Injectable()
export class SubsidyPaymentHistory {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
  ) {}

  forCase(actor: ActorContext, caseId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const ctx = await this.cases.context(tx, caseId);
      assertCanReadCase(ctx, actor, caps, {
        oversight: ['finance.agreement.approve', 'finance.payment.read'],
        granted: await this.cases.hasReadGrant(tx, caseId, caps),
      });
      const today = await this.calendar.today(tx);
      const agreements = await tx.db
        .select()
        .from(subsidyAgreement)
        .where(
          and(
            eq(subsidyAgreement.caseId, caseId),
            inArray(subsidyAgreement.status, ['incomplete', 'review', 'approved', 'ended']),
          ),
        );
      const ids = agreements.map((a) => a.id);
      const lines = await tx.db
        .select({ s: subsidyPayment, paidOn: paymentRun.paidOn })
        .from(subsidyPayment)
        .innerJoin(paymentRun, eq(paymentRun.id, subsidyPayment.runId))
        .where(and(eq(subsidyPayment.caseId, caseId), ne(subsidyPayment.status, 'cancelled')))
        .orderBy(desc(subsidyPayment.periodMonth), desc(subsidyPayment.serviceFrom));
      const periods = ids.length
        ? await tx.db.select().from(subsidyRatePeriod).where(inArray(subsidyRatePeriod.agreementId, ids))
        : [];
      const suspensions = ids.length
        ? await tx.db.select().from(subsidySuspension).where(inArray(subsidySuspension.agreementId, ids))
        : [];
      const childIds = [...new Set(agreements.map((a) => a.childPersonId))];
      const children = await this.persons.summaries(tx, childIds);
      const births = new Map(children.map((c) => [c.id, c.birthDate]));
      const names = new Map<string, string>();
      const payeeName = async (id: string | null) => {
        if (!id) return null;
        if (!names.has(id)) names.set(id, (await this.providers.get(tx, id)).name);
        return names.get(id)!;
      };
      const params = agreements.length ? await readSubsidyParameters(this.defs, tx) : null;

      const payments = [];
      for (const { s, paidOn } of lines)
        payments.push({
          id: s.id,
          agreementId: s.agreementId,
          childPersonId: s.childPersonId,
          paymentNumber: s.paymentNumber,
          detailNumber: s.detailNumber,
          paymentDate: s.status === 'approved' ? paidOn : null,
          program: s.program,
          status: s.status === 'approved' ? 'paid' : 'pending',
          periodMonth: s.periodMonth,
          serviceFrom: s.serviceFrom,
          serviceTo: s.serviceTo,
          days: s.days,
          amountCents: s.amountCents,
          fundingSource: s.fundingSource,
          payeeName: await payeeName(s.providerRefId),
        });

      const views = [];
      for (const a of agreements) {
        const own = periods.filter((r) => r.agreementId === a.id);
        const susp = suspensions.filter((x) => x.agreementId === a.id);
        const paidLines = lines.filter((l) => l.s.agreementId === a.id).map((l) => l.s);
        const birth = births.get(a.childPersonId) ?? null;
        const endOn = effectiveAgreementEnd(a) ?? (birth && params ? agreementEndOn(birth, params) : null);
        const current = own.find((r) => r.approvedEndOn && r.beginOn <= today && today <= r.approvedEndOn);
        const suspendedNow = susp.find(
          (x) =>
            x.approvedFromOn && x.approvedFromOn <= today && (!x.approvedToOn || today <= x.approvedToOn),
        );
        const pending = susp.find((x) => x.status === 'review');
        const last = lines.find((l) => l.s.agreementId === a.id && l.s.status === 'approved');
        const latestMonth = paidLines
          .map((l) => l.periodMonth.slice(0, 7))
          .sort()
          .at(-1);
        const payable = a.status === 'approved' || a.status === 'ended';
        views.push({
          id: a.id,
          program: a.program,
          agreementType: a.agreementType,
          status: a.status,
          childPersonId: a.childPersonId,
          startOn: a.startOn,
          endOn,
          currentRate: current
            ? {
                ratePeriodId: current.id,
                beginOn: current.beginOn,
                endOn: current.approvedEndOn,
                monthlyCents: current.monthlyCents,
                dailyRateCents: dailyRateCents(current.monthlyCents, params ?? undefined),
                payeeName: await payeeName(current.providerRefId ?? a.provider1RefId),
              }
            : null,
          suspension: suspendedNow
            ? {
                state: 'suspended' as const,
                fromOn: suspendedNow.approvedFromOn,
                toOn: suspendedNow.approvedToOn,
                reason: suspendedNow.reason,
              }
            : pending
              ? {
                  state: 'pending' as const,
                  fromOn: pending.fromOn,
                  toOn: pending.toOn,
                  reason: pending.reason,
                }
              : null,
          lastPayment: last
            ? { paymentDate: last.paidOn, periodMonth: last.s.periodMonth, amountCents: last.s.amountCents }
            : null,
          nextPaymentMonth:
            payable && params && !a.medicalOnly
              ? nextPayableMonth(
                  {
                    fromMonth: latestMonth ?? (a.startOn ?? today).slice(0, 7),
                    agreement: { startOn: a.startOn, endOn, endedOn: a.endedOn },
                    periods: own,
                    suspensions: susp,
                    paid: paidLines,
                  },
                  params,
                )
              : null,
        });
      }
      return {
        caseId,
        caseNumber: ctx.caseNumber,
        today,
        children: children.map((c) => ({
          personId: c.id,
          name: `${c.givenName} ${c.familyName}`,
          personNumber: c.personNumber,
          birthDate: c.birthDate,
          age: c.birthDate ? ageOn(c.birthDate, today) : null,
          sex: c.sex,
        })),
        agreements: views,
        payments,
      };
    });
  }
}
