import { Inject, Injectable } from '@nestjs/common';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { PROVIDER_DIRECTORY, type ProviderDirectory } from '../../provider/provider.api.js';
import { APPROVAL_QUEUE, type ApprovalQueue } from '../../workflow/workflow.api.js';
import { SubsidyAgreementFacts } from './subsidy-agreement-facts.js';
import { completionCriteria } from './subsidy-agreement-rules.js';

const APPROVE = 'casework.case.approve';
const REASSIGN = 'workflow.approval.reassign';

/**
 * Increment 274 (GAP1-39, GAP1-40, GAP2-6; defect D4): the case's guardianship agreements as the
 * Agreement step shows them to the worker and to the supervisor — every saved value (the signatures
 * too), the completion criteria (the submit guards), the program's agreement types, who signed and
 * when, and the pending approval when the signed-in supervisor may decide it on the page.
 */
@Injectable()
export class SubsidyAgreementView {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly facts: SubsidyAgreementFacts,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
  ) {}

  view(actor: ActorContext, caseId: string, program: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const ctx = await this.facts.assertCanReadCase(tx, caseId, caps);
      const rows = await this.facts.list(tx, caseId, program);
      const names = await this.users.names(tx, [
        ...new Set(
          rows
            .flatMap((r) => [r.submittedBy, r.decidedBy, r.updatedBy])
            .filter((x): x is string => Boolean(x)),
        ),
      ]);
      const who = (id: string | null) => (id ? (names[id] ?? 'Unknown user') : null);
      const ids = [...new Set(rows.flatMap((r) => [r.provider1RefId, r.provider2RefId]))].filter(
        (x): x is string => Boolean(x),
      );
      const known = new Map(
        (await Promise.all(ids.map((id) => this.providers.get(tx, id)))).map((p) => [p.id, p]),
      );
      // Who is paid (the payees fix): provider 1 is the primary, provider 2 the secondary.
      const payees = (r: (typeof rows)[number]) =>
        [r.provider1RefId, r.provider2RefId].flatMap((id, i) => {
          const p = id ? known.get(id) : undefined;
          return p ? [{ position: i + 1, id: p.id, providerId: p.externalId, name: p.name }] : [];
        });
      const agreements = [];
      for (const r of rows) {
        const pending = r.status === 'review' ? await this.approvals.pendingFor(tx, r.id) : null;
        const mayDecide =
          pending !== null &&
          caps.includes(APPROVE) &&
          pending.submittedBy !== actor.userId &&
          (!pending.assignedTo || pending.assignedTo === actor.userId || caps.includes(REASSIGN));
        agreements.push({
          id: r.id,
          version: r.version,
          childPersonId: r.childPersonId,
          program: r.program,
          status: r.status,
          agreementType: r.agreementType,
          startOn: r.startOn,
          endOn: r.endOn,
          signer1SignedOn: r.signer1SignedOn,
          signer2SignedOn: r.signer2SignedOn,
          directorSignedOn: r.directorSignedOn,
          signatures: r.signatures,
          signedDocumentUploaded: r.signedDocumentUploaded,
          checklistAnswers: r.checklistAnswers,
          iveDeterminationId: r.iveDeterminationId,
          payees: payees(r),
          submittedAt: r.submittedAt?.toISOString() ?? null,
          submittedByName: who(r.submittedBy),
          decidedAt: r.decidedAt?.toISOString() ?? null,
          decidedByName: who(r.decidedBy),
          decisionNote: r.decisionNote,
          updatedAt: r.updatedAt.toISOString(),
          updatedByName: who(r.updatedBy),
          checks: completionCriteria(await this.facts.problems(tx, r)),
          approval: mayDecide && pending ? { id: pending.id, version: pending.version } : null,
        });
      }
      return {
        caseId,
        program,
        types: await this.facts.typesOf(tx, program),
        canEdit:
          ctx.familyWorkerId === actor.userId &&
          caps.includes('finance.agreement.use') &&
          caps.includes('casework.case.use') &&
          !ctx.sealed,
        agreements,
      };
    });
  }
}
