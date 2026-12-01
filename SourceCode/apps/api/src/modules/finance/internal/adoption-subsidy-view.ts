import type { subsidyAgreement } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { ADOPTION_SUBSIDY_GATE, type AdoptionSubsidyGate } from '../../casework/casework.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { PROVIDER_DIRECTORY, type ProviderDirectory } from '../../provider/provider.api.js';
import {
  APPROVAL_QUEUE,
  type ApprovalQueue,
  DEFINITION_READER,
  type DefinitionReader,
} from '../../workflow/workflow.api.js';
import { adoptionCompletionCriteria } from './adoption-subsidy-rules.js';
import { SubsidyAgreementFacts } from './subsidy-agreement-facts.js';
import { readSubsidyParameters } from './subsidy-parameters.js';
import { agreementEndOn } from './subsidy-rates.js';

type Row = typeof subsidyAgreement.$inferSelect;
const APPROVE = 'casework.case.approve';
const REASSIGN = 'workflow.approval.reassign';

/** An adoptive family's provider as the agreement shows it: the provider ID and its two caregivers. */
export interface AdoptiveProvider {
  readonly id: string;
  readonly providerId: string;
  readonly name: string;
  readonly caregiver1: string | null;
  readonly caregiver2: string | null;
}

/**
 * Increment 282 (ADP3-23…3-33, ADP4-22; defect D4 as in 274): the child's adoption subsidy agreements
 * as the adoption planning page's subsidy stop shows them to the worker and the supervisor — every
 * saved value, the adoptive parents (provider IDs and names from the provider's household), the
 * completion criteria, the program's types, the new agreement's defaults (start today = the first
 * payment day, end = the 18th birthday, the adoptive family's provider) and the pending approval the
 * signed-in supervisor may decide on the page.
 */
@Injectable()
export class AdoptionSubsidyView {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly facts: SubsidyAgreementFacts,
    @Inject(ADOPTION_SUBSIDY_GATE) private readonly gate: AdoptionSubsidyGate,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
  ) {}

  view(actor: ActorContext, caseId: string, childPersonId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const ctx = await this.facts.assertCanReadCase(tx, caseId, caps);
      const rows = (await this.facts.list(tx, caseId, 'adoption')).filter(
        (r) => r.childPersonId === childPersonId,
      );
      const adoption = await this.gate.adoption(tx, caseId, childPersonId);
      const names = await this.users.names(tx, [
        ...new Set(rows.flatMap((r) => [r.submittedBy, r.decidedBy, r.updatedBy]).filter(isId)),
      ]);
      const who = (id: string | null) => (id ? (names[id] ?? 'Unknown user') : null);
      const known = await this.providerMap(tx, [
        adoption?.providerRefId ?? null,
        ...rows.flatMap((r) => [r.provider1RefId, r.provider2RefId]),
      ]);
      const agreements = [];
      for (const r of rows) agreements.push(await this.row(tx, actor, r, caps, known, who));
      return {
        caseId,
        childPersonId,
        adoptionId: adoption?.adoptionId ?? null,
        types: await this.facts.typesOf(tx, 'adoption'),
        canEdit:
          ctx.familyWorkerId === actor.userId &&
          caps.includes('finance.agreement.use') &&
          caps.includes('casework.case.use') &&
          !ctx.sealed,
        defaults: {
          startOn: await this.calendar.today(tx),
          endOn: await this.endOn(tx, childPersonId),
          provider: (adoption?.providerRefId && known.get(adoption.providerRefId)) || null,
        },
        agreements,
      };
    });
  }

  private async row(
    tx: Tx,
    actor: ActorContext,
    r: Row,
    caps: readonly string[],
    known: Map<string, AdoptiveProvider>,
    who: (id: string | null) => string | null,
  ) {
    const pending = r.status === 'review' ? await this.approvals.pendingFor(tx, r.id) : null;
    const mayDecide =
      pending !== null &&
      caps.includes(APPROVE) &&
      pending.submittedBy !== actor.userId &&
      (!pending.assignedTo || pending.assignedTo === actor.userId || caps.includes(REASSIGN));
    const p1 = r.provider1RefId ? (known.get(r.provider1RefId) ?? null) : null;
    const p2 = r.provider2RefId ? (known.get(r.provider2RefId) ?? null) : null;
    return {
      id: r.id,
      version: r.version,
      childPersonId: r.childPersonId,
      status: r.status,
      agreementType: r.agreementType,
      startOn: r.startOn,
      endOn: r.endOn,
      underAppeal: r.underAppeal,
      offered: r.offered,
      offerAcceptedOn: r.offerAcceptedOn,
      provider1: p1,
      provider2: p2,
      // ADP3-25: Adoptive parent 1 and 2 are the provider's caregivers; a second provider names parent 2.
      parent1: p1?.caregiver1 ?? null,
      parent2: r.singleParent ? null : (p2?.caregiver1 ?? p1?.caregiver2 ?? null),
      provider2Id: r.singleParent ? null : (p2?.providerId ?? (p1?.caregiver2 ? p1.providerId : null)),
      singleParent: r.singleParent,
      signer1SignedOn: r.signer1SignedOn,
      signer2SignedOn: r.signer2SignedOn,
      directorSignedOn: r.directorSignedOn,
      signatures: r.signatures,
      onlyIfSubsidyPaid: r.onlyIfSubsidyPaid,
      medicalOnly: r.medicalOnly,
      comments: r.comments,
      placedFrom: r.placedFrom,
      placedBy: r.placedBy,
      iveDeterminationId: r.iveDeterminationId,
      originCaseId: r.originCaseId,
      submittedAt: r.submittedAt?.toISOString() ?? null,
      submittedByName: who(r.submittedBy),
      decidedAt: r.decidedAt?.toISOString() ?? null,
      decidedByName: who(r.decidedBy),
      decisionNote: r.decisionNote,
      updatedAt: r.updatedAt.toISOString(),
      updatedByName: who(r.updatedBy),
      checks: adoptionCompletionCriteria(await this.facts.problems(tx, r)),
      approval: mayDecide && pending ? { id: pending.id, version: pending.version } : null,
    };
  }

  /** The providers with their current caregivers 1 and 2 (the household from the provider product). */
  private async providerMap(tx: Tx, ids: readonly (string | null)[]) {
    const unique = [...new Set(ids.filter(isId))];
    const out = new Map<string, AdoptiveProvider>();
    if (!unique.length) return out;
    const households = await this.providers.households(tx, unique);
    for (const id of unique) {
      const p = await this.providers.get(tx, id);
      const members = households.find((h) => h.providerId === id)?.members ?? [];
      const at = (pos: number) => {
        const m = members.find((x) => x.caregiverPosition === pos && !x.toOn);
        return m && (m.givenName || m.familyName)
          ? [m.givenName, m.familyName].filter(Boolean).join(' ')
          : null;
      };
      out.set(id, { id, providerId: p.externalId, name: p.name, caregiver1: at(1), caregiver2: at(2) });
    }
    return out;
  }

  private async endOn(tx: Tx, childPersonId: string): Promise<string | null> {
    const [child] = await this.persons.summaries(tx, [childPersonId]);
    if (!child?.birthDate) return null;
    return agreementEndOn(child.birthDate, await readSubsidyParameters(this.defs, tx));
  }
}

function isId(x: string | null | undefined): x is string {
  return Boolean(x);
}
