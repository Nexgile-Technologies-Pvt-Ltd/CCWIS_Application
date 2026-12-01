import { Inject, Injectable } from '@nestjs/common';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { assertCanReadCase, SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { PROVIDER_DIRECTORY, type ProviderDirectory } from '../../provider/provider.api.js';
import {
  APPROVAL_QUEUE,
  type ApprovalQueue,
  DEFINITION_READER,
  type DefinitionReader,
} from '../../workflow/workflow.api.js';
import { addBlockedReason, isEndEarly, rateDefaults, rateRail } from './subsidy-rate-facts.js';
import { type AgreementRow, type RatePeriodRow, SubsidyRatePeriods } from './subsidy-rate-periods.js';
import { readSubsidyParameters } from './subsidy-parameters.js';
import {
  dailyRateCents,
  effectiveAgreementEnd,
  formatDollars,
  type SubsidyProgram,
  type SubsidyRecordStatus,
} from './subsidy-rates.js';

/** Supervisors and payment staff may read the rates of cases they oversee (as the Payments tab). */
const OVERSIGHT = ['finance.agreement.approve', 'finance.payment.read'];

/**
 * Increment 275 (GAP3-10, GAP3-21, ADP3-35…3-42): the rate periods of a child's guardianship or
 * adoption agreement as the rate step and the rail show them: the agreement's start and end (the
 * guardianship start is the custody and guardianship order date), the grid, the add dialog's
 * defaults, why "+Add" is disabled, the cap (Q10), the supervisor's decision handle and the rail
 * facts (current monthly amount and daily rate, days left, next period needed by, pending period).
 */
@Injectable()
export class SubsidyRateView {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly rates: SubsidyRatePeriods,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
  ) {}

  forCase(
    actor: ActorContext,
    caseId: string,
    childPersonId: string,
    program: SubsidyProgram,
    caps: readonly string[],
  ) {
    return this.uow.run(actor, async (tx) => {
      const ctx = await this.cases.context(tx, caseId);
      assertCanReadCase(ctx, actor, caps, {
        oversight: OVERSIGHT,
        granted: await this.cases.hasReadGrant(tx, caseId, caps),
      });
      const a = await this.rates.checks.agreementFor(tx, caseId, childPersonId, program);
      const canWork =
        ctx.familyWorkerId === actor.userId &&
        caps.includes('finance.agreement.use') &&
        ctx.status === 'open' &&
        !ctx.sealed;
      const base = { caseId, caseNumber: ctx.caseNumber, childPersonId, program, canWork };
      if (!a)
        return {
          ...base,
          agreement: null,
          periods: [],
          defaults: null,
          addBlockedReason: null,
          cap: null,
          rail: null,
          parameters: null,
        };
      return { ...base, ...(await this.agreementView(tx, actor, a, caps)) };
    });
  }

  /** The deep link's facts: which case, child and program a rate period belongs to. */
  locate(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const { a } = await this.rates.load(tx, id);
      const ctx = await this.cases.context(tx, a.caseId);
      assertCanReadCase(ctx, actor, caps, {
        oversight: OVERSIGHT,
        granted: await this.cases.hasReadGrant(tx, a.caseId, caps),
      });
      return { id, agreementId: a.id, caseId: a.caseId, childPersonId: a.childPersonId, program: a.program };
    });
  }

  private async agreementView(tx: Tx, actor: ActorContext, a: AgreementRow, caps: readonly string[]) {
    const params = await readSubsidyParameters(this.defs, tx);
    const today = await this.calendar.today(tx);
    const rows = await this.rates.checks.periods(tx, a.id);
    const periods = rows.map((p) => ({ ...p, status: p.status as SubsidyRecordStatus }));
    const endOn = effectiveAgreementEnd(a);
    const ids = [
      ...new Set([a.provider1RefId, a.provider2RefId, ...rows.map((r) => r.providerRefId)]),
    ].filter((x): x is string => Boolean(x));
    const known = new Map(
      (await Promise.all(ids.map((id) => this.providers.get(tx, id)))).map((p) => [p.id, p]),
    );
    const provider = (id: string | null) => {
      const p = id ? known.get(id) : undefined;
      return p ? { id: p.id, providerId: p.externalId, name: p.name } : null;
    };
    const defaults = rateDefaults(
      { today, agreementStartOn: a.startOn, agreementEndOn: endOn, periods },
      params,
    );
    const { capCents, rule } = await this.rates.checks.cap(tx, a);
    return {
      agreement: {
        id: a.id,
        status: a.status,
        agreementType: a.agreementType,
        startOn: a.startOn,
        endOn,
        providers: [provider(a.provider1RefId), provider(a.provider2RefId)].filter((p) => p !== null),
      },
      periods: await Promise.all(rows.map((r) => this.period(tx, actor, r, caps, provider, params))),
      defaults,
      addBlockedReason: addBlockedReason(periods, defaults),
      cap: {
        capCents,
        aboveCap: rule.aboveCap,
        message: capCents === null ? null : rule.message.replace('{cap}', formatDollars(capCents)),
      },
      rail: rateRail({ today, agreementEndOn: endOn, periods }, params),
      parameters: {
        monthsPerYear: params.monthsPerYear,
        daysPerYear: params.daysPerYear,
        rateMaxDays: params.rateMaxDays,
        rateDefaultYears: params.rateDefaultYears,
      },
    };
  }

  private async period(
    tx: Tx,
    actor: ActorContext,
    r: RatePeriodRow,
    caps: readonly string[],
    provider: (id: string | null) => { id: string; providerId: string; name: string } | null,
    params: { monthsPerYear: number; daysPerYear: number },
  ) {
    const pending = r.status === 'review' ? await this.approvals.pendingFor(tx, r.id) : null;
    const mayDecide =
      pending !== null &&
      caps.includes('casework.case.approve') &&
      pending.submittedBy !== actor.userId &&
      (!pending.assignedTo || pending.assignedTo === actor.userId);
    return {
      id: r.id,
      version: r.version,
      status: r.status,
      endEarly: isEndEarly(r),
      provider: provider(r.providerRefId),
      rateType: r.rateType,
      transactionOn: r.transactionOn,
      beginOn: r.beginOn,
      endOn: r.endOn,
      approvedEndOn: r.approvedEndOn,
      monthlyCents: r.monthlyCents,
      dailyCents: dailyRateCents(r.monthlyCents, params),
      negotiatedOn: r.negotiatedOn,
      approvalOn: r.approvalOn,
      rateOverride: r.rateOverride,
      capCents: r.capCents,
      stateOfficeApproved: r.stateOfficeApproved,
      stateOfficeApprovedOn: r.stateOfficeApprovedOn,
      specialNeeds: r.specialNeeds,
      specialNeedsBasis: r.specialNeedsBasis,
      relationship: r.relationship,
      notes: r.notes,
      decisionNote: r.decisionNote,
      submittedAt: r.submittedAt ? r.submittedAt.toISOString() : null,
      decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
      approval: mayDecide ? { id: pending.id, version: pending.version } : null,
    };
  }
}
