import { Inject, Injectable } from '@nestjs/common';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { assertCanReadCase, SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { PROVIDER_DIRECTORY, type ProviderDirectory } from '../../provider/provider.api.js';
import {
  APPROVAL_QUEUE,
  type ApprovalQueue,
  DEFINITION_READER,
  type DefinitionReader,
} from '../../workflow/workflow.api.js';
import { addDays } from './months.js';
import { changeBlockedReason, changeRail, EXTENSION_REDETERMINATION } from './subsidy-change-facts.js';
import { type ChangeRow, SubsidyChanges } from './subsidy-changes.js';
import { readSubsidyParameters } from './subsidy-parameters.js';
import { effectiveAgreementEnd, latestExtensionEnd, type SubsidyProgram } from './subsidy-rates.js';

/** Supervisors and payment staff may read the changes of cases they oversee (as the Payments tab). */
const OVERSIGHT = ['finance.agreement.approve', 'finance.payment.read'];

/**
 * Increment 279: the agreement changes of a child's guardianship or adoption agreement as the
 * reusable "Agreement changes" screen shows them: the guardians or adoptive parents with their
 * provider IDs (and whether a switch is allowed), the end in force and the latest extension end,
 * the requests (switch or extension, status, the supervisor's decision handle), the next step after
 * an approved switch (a new rate period for the new primary), and the rail facts.
 */
@Injectable()
export class SubsidyChangeView {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly changes: SubsidyChanges,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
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
      const a = await this.changes.checks.agreementFor(tx, caseId, childPersonId, program);
      const canWork =
        ctx.familyWorkerId === actor.userId &&
        caps.includes('finance.agreement.use') &&
        ctx.status === 'open' &&
        !ctx.sealed &&
        a?.status === 'approved';
      const base = {
        caseId,
        caseNumber: ctx.caseNumber,
        childPersonId,
        program,
        canWork,
        redetermination: EXTENSION_REDETERMINATION,
      };
      if (!a)
        return { ...base, agreement: null, changes: [], blockedReason: null, nextRate: null, rail: null };
      const params = await readSubsidyParameters(this.defs, tx);
      const [child] = await this.persons.summaries(tx, [childPersonId]);
      const birthDate = child?.birthDate ?? null;
      const rows = await this.changes.rows(tx, a.id);
      const { from, to } = await this.changes.providersOf(tx, a);
      const ids = [...new Set([from, to, ...rows.flatMap((r) => [r.fromProviderRefId, r.toProviderRefId])])];
      const known = new Map<string, { id: string; providerId: string; name: string }>();
      for (const id of ids.filter((x): x is string => Boolean(x))) {
        const p = await this.providers.get(tx, id);
        known.set(id, { id: p.id, providerId: p.externalId, name: p.name });
      }
      const provider = (id: string | null) => (id ? (known.get(id) ?? null) : null);
      const switchAllowed = Boolean(from && to && from !== to);
      return {
        ...base,
        agreement: {
          id: a.id,
          status: a.status,
          startOn: a.startOn,
          endOn: effectiveAgreementEnd(a),
          originalEndOn: a.endOn,
          extendedTo: a.extendedTo,
          latestExtensionEnd: birthDate ? latestExtensionEnd(birthDate, params) : null,
          maxExtendedAge: params.maxExtendedAge,
          primary: provider(from),
          secondary: provider(to),
          switchAllowed,
          switchBlockedReason: switchAllowed
            ? null
            : `A switch needs both the primary and the secondary ${program === 'adoption' ? 'adoptive parent' : 'guardian'} with their own provider ID.`,
        },
        changes: await Promise.all(rows.map((r) => this.row(tx, actor, r, caps, provider))),
        blockedReason: changeBlockedReason(a.status, rows),
        nextRate: await this.nextRate(tx, a.id, rows, provider),
        rail: changeRail(a, rows),
      };
    });
  }

  /** The deep link's facts: which case, child and program a change belongs to. */
  locate(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const { a } = await this.changes.load(tx, id);
      const ctx = await this.cases.context(tx, a.caseId);
      assertCanReadCase(ctx, actor, caps, {
        oversight: OVERSIGHT,
        granted: await this.cases.hasReadGrant(tx, a.caseId, caps),
      });
      return { id, agreementId: a.id, caseId: a.caseId, childPersonId: a.childPersonId, program: a.program };
    });
  }

  /**
   * After an approved switch: the new primary needs a rate period from the day after the effective
   * date, until one begins then or later (the notice disappears once it is added).
   */
  private async nextRate(
    tx: Tx,
    agreementId: string,
    rows: readonly ChangeRow[],
    provider: (id: string | null) => { id: string; providerId: string; name: string } | null,
  ) {
    const last = rows
      .filter((r) => r.kind === 'switch-payee' && r.status === 'approved')
      .sort((x, y) => y.effectiveOn.localeCompare(x.effectiveOn))[0];
    if (!last) return null;
    const beginOn = addDays(last.effectiveOn, 1);
    const periods = await this.changes.checks.periods(tx, agreementId);
    if (periods.some((p) => p.status !== 'denied' && p.beginOn >= beginOn)) return null;
    return { beginOn, provider: provider(last.toProviderRefId) };
  }

  private async row(
    tx: Tx,
    actor: ActorContext,
    r: ChangeRow,
    caps: readonly string[],
    provider: (id: string | null) => { id: string; providerId: string; name: string } | null,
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
      kind: r.kind,
      status: r.status,
      effectiveOn: r.effectiveOn,
      from: provider(r.fromProviderRefId),
      to: provider(r.toProviderRefId),
      extendTo: r.extendTo,
      reason: r.reason,
      notes: r.notes,
      ratePeriodId: r.ratePeriodId,
      decisionNote: r.decisionNote,
      submittedAt: r.submittedAt ? r.submittedAt.toISOString() : null,
      decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
      approval: mayDecide ? { id: pending.id, version: pending.version } : null,
    };
  }
}
