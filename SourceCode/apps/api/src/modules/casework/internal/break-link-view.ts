import { Inject, Injectable } from '@nestjs/common';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { PROVIDER_DIRECTORY, type ProviderDirectory } from '../../provider/provider.api.js';
import {
  APPROVAL_QUEUE,
  type ApprovalQueue,
  DEFINITION_READER,
  type DefinitionReader,
} from '../../workflow/workflow.api.js';
import type { AdoptionRow } from './adoption-checks.js';
import { stopStates } from './adoption-stops.js';
import { breakLinkFacts, dayIn } from './break-link-checks.js';
import { loadCase, type ServiceCaseRow } from './casework.store.js';
import { CourtLink } from './court-link.js';
import { mayDecide } from './permanency-plan-facts.js';
import { RemovalListeners } from './removal-listeners.js';

const KIND = 'casework.break-the-link';
/** The approval status words of the form's footer and the planning status (ADP4-23). */
const STATUS: Record<string, string> = {
  none: 'Not submitted',
  submitted: 'Waiting for the supervisor',
  returned: 'Returned for changes',
  approved: 'Approved',
};

export interface BreakLinkWho {
  readonly userId: string;
  readonly caps: readonly string[];
}

/**
 * Increment 283 (ADP4-23, ADP4-24, ADP4-26, ADP4-29, ADP4-34; defect D10): ONE view model of Break the
 * link for the worker and the supervisor. The "Add break link" form's facts tick themselves from the
 * records; the worker enters only the associated court order date. The record grid has the request's
 * row once it is sent. After the approval the row is view-only and the family worker may create the
 * adoption case (decision Q2); once created, the case number replaces the action.
 */
@Injectable()
export class BreakLinkView {
  constructor(
    private readonly court: CourtLink,
    private readonly listeners: RemovalListeners,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
  ) {}

  /** The facts, in the agency's time zone (D19). */
  async facts(tx: Tx, row: AdoptionRow) {
    const timeZone = await this.calendar.timeZone(tx);
    return breakLinkFacts(tx, { court: this.court, listeners: this.listeners, timeZone }, row);
  }

  async view(tx: Tx, row: AdoptionRow, c: ServiceCaseRow, who: BreakLinkWho) {
    const timeZone = await this.calendar.timeZone(tx);
    const { details: d, checks } = await this.facts(tx, row);
    const stop = (await stopStates(tx, this.stopsDeps, row)).find((s) => s.key === 'break-the-link');
    const provider = d.placement
      ? await this.providers.get(tx, d.placement.providerId).catch(() => null)
      : null;
    const request = (await this.approvals.historyFor(tx, [row.caseId]))
      .filter((h) => h.kind === KIND && h.subjectId === row.id)
      .sort((a, b) => a.submittedAt.localeCompare(b.submittedAt))
      .at(-1);
    const pending = row.breakStatus === 'submitted' ? await this.approvals.pendingFor(tx, row.id) : null;
    const decided = request && !['pending', 'cancelled'].includes(request.status);
    const ids = [request?.submittedBy, decided ? request?.decidedBy : null].filter((x): x is string => !!x);
    const names = ids.length ? await this.users.names(tx, [...new Set(ids)]) : {};
    const familyWorker =
      c.familyWorkerId === who.userId && who.caps.includes('casework.case.use') && c.status === 'open';
    const workable = familyWorker && !c.sealedAt && row.status === 'finalised';
    const finalized = row.status === 'finalised' && d.removalEnded;
    const adoptionCase = row.adoptionCaseId ? await this.adoptionCase(tx, row.adoptionCaseId) : null;
    const sent = row.breakStatus !== 'none';
    const flags = {
      legallyFree: met(checks, 'legally-free'),
      placement: met(checks, 'pre-adoptive-placement') && d.removalEnded,
      agreement: met(checks, 'agreement-signed'),
      finalized,
    };
    return {
      planBeginOn: dayIn(timeZone, row.createdAt),
      planningStatus: STATUS[row.disclosureStatus] ?? row.disclosureStatus,
      legallyFree: { met: flags.legallyFree, tprParent1On: d.tprParent1On, tprParent2On: d.tprParent2On },
      placement: {
        met: flags.placement,
        providerName: provider?.name ?? null,
        setting: d.placement?.setting ?? null,
        beginOn: d.placement?.beginOn ?? null,
        endOn: d.placement?.endOn ?? null,
        approvalStatus: d.placement ? 'Approved' : null,
        removalStartOn: d.placement?.removalStartOn ?? null,
        removalEndOn: d.placement?.removalEndOn ?? null,
      },
      agreement: { met: flags.agreement, signedOn: d.agreementSignedOn, fromSubsidy: d.agreementFromSubsidy },
      // D9: the finalisation date is the adoption decree's order date; enabled once the removal ended.
      finalization: { met: finalized, enabled: d.removalEnded, finalizationOn: d.finalizationOn },
      courtOrderOn: row.breakCourtOrderOn,
      status: row.breakStatus,
      statusLabel: STATUS[row.breakStatus] ?? row.breakStatus,
      note: row.breakNote,
      submittedByName: request ? (names[request.submittedBy] ?? 'Unknown user') : null,
      submittedAt: request?.submittedAt ?? null,
      decidedByName: decided && request?.decidedBy ? (names[request.decidedBy] ?? 'Unknown user') : null,
      decidedAt: decided ? (request?.decidedAt ?? null) : null,
      checks: [...(await this.baseChecks(row, d.removalEnded)), ...checks],
      locked: stop?.locked ?? false,
      waitingFor: stop?.waitingFor ?? [],
      editable: workable && !stop?.locked && ['none', 'returned'].includes(row.breakStatus),
      decision: pending && mayDecide(pending, who) ? { id: pending.id, version: pending.version } : null,
      canCreateCase: workable && row.breakStatus === 'approved' && !row.adoptionCaseId,
      newName: row.breakStatus === 'approved' && !row.adoptionCaseId ? await this.newName(tx, row) : null,
      adoptionCase,
      records: sent
        ? [
            {
              planBeginOn: dayIn(timeZone, row.createdAt),
              ...flags,
              caseCreatedOn: adoptionCase?.createdOn ?? null,
              status: row.breakStatus,
              statusLabel: STATUS[row.breakStatus] ?? row.breakStatus,
            },
          ]
        : [],
    };
  }

  /** The request's own checks besides the record facts (the workflow's guards). */
  private baseChecks(row: AdoptionRow, removalEnded: boolean) {
    return Promise.resolve([
      {
        key: 'finalised',
        label: 'Adoption finalised',
        met: row.status === 'finalised',
        detail: row.finalisedOn ?? 'Not yet',
      },
      {
        key: 'removal-ended',
        label: 'Exit from care approved; the removal has ended',
        met: removalEnded,
        detail: removalEnded ? 'Ended' : 'Still in care',
      },
      {
        key: 'court-order-recorded',
        label: 'Associated court order date entered',
        met: Boolean(row.breakCourtOrderOn),
        detail: row.breakCourtOrderOn ?? 'Missing',
      },
    ]);
  }

  /**
   * ADP4-37: the new person's name: the child's given name and the adoptive parent 1's family name
   * (the adoptive home's first caregiver), else the child's own family name. The worker may change it.
   */
  async newName(tx: Tx, row: AdoptionRow) {
    const [child] = await this.persons.summaries(tx, [row.childPersonId]);
    const providerId = row.adoptiveProviderId ?? (await this.facts(tx, row)).details.placement?.providerId;
    const [household] = providerId ? await this.providers.households(tx, [providerId]).catch(() => []) : [];
    const parent1 = household?.members.find((m) => m.caregiverPosition === 1 && !m.toOn);
    return {
      givenName: row.adoptiveGivenName ?? child?.givenName ?? '',
      familyName: row.adoptiveFamilyName ?? parent1?.familyName ?? child?.familyName ?? '',
    };
  }

  private async adoptionCase(tx: Tx, id: string) {
    const c = await loadCase(tx, id).catch(() => null);
    if (!c) return null;
    const timeZone = await this.calendar.timeZone(tx);
    return { id: c.id, caseNumber: c.caseNumber, createdOn: dayIn(timeZone, c.openedAt) };
  }

  /**
   * Increment 287 (found by the adoption live walk): the subsidy agreements too, as the guard in
   * break-link.ts reads them. Without them `subsidy-approved` never held here, so the stop showed
   * "locked, waiting for Adoption subsidy" and the worker had no "Add break link" even though the
   * stepper said the subsidy stop was done.
   */
  private get stopsDeps() {
    return { defs: this.defs, court: this.court, responses: this.responses, subsidies: this.listeners };
  }
}

const met = (checks: readonly { key: string; met: boolean }[], key: string) =>
  Boolean(checks.find((c) => c.key === key)?.met);
