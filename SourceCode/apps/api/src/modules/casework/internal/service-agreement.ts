import {
  ConcurrencyConflictError,
  ForbiddenError,
  InvalidTransitionError,
  ValidationError,
} from '@ccwis/contracts';
import { serviceAgreement } from '@ccwis/db';
import type { Actor } from '@ccwis/engine-workflow';
import {
  Body,
  Controller,
  Headers,
  Inject,
  Injectable,
  type OnModuleInit,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { assertVersion, parseIfMatch, parseBody } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import {
  capabilitiesOf,
  RequirePermission,
  USER_DIRECTORY,
  type UserDirectory,
} from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import {
  addHours,
  APPROVAL_QUEUE,
  APPROVAL_REGISTRY,
  type ApprovalDecision,
  type ApprovalQueue,
  type ApprovalRegistry,
  DEFINITION_READER,
  type DefinitionReader,
  type PendingApproval,
} from '../../workflow/workflow.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { checkSupervisor } from './case-closure-extras.js';
import { assertFamilyWorker, caseworkHours, loadCase, members } from './casework.store.js';

const KIND = 'casework.service-agreement';
const RECORD = 'casework.service-agreement';

/** The case's latest service agreement, or null. */
export async function agreementOf(tx: Tx, caseId: string) {
  const [row] = await tx.db
    .select()
    .from(serviceAgreement)
    .where(eq(serviceAgreement.caseId, caseId))
    .orderBy(desc(serviceAgreement.createdAt))
    .limit(1);
  return row ?? null;
}

/**
 * Increment 156 (CJAMS Service Agreement grid, v3 35m40s–37m20s: AGREEMENT DATE, SIGN OBTAINED,
 * APPROVAL STATUS, APPROVED DATE, ACTION): every agreement of the case, newest first, with the
 * names the grid, the view and the download show; `agreement` is the latest (the one the worker edits).
 */
export async function agreementsOf(tx: Tx, caseId: string, users: UserDirectory) {
  const rows = await tx.db
    .select()
    .from(serviceAgreement)
    .where(eq(serviceAgreement.caseId, caseId))
    .orderBy(desc(serviceAgreement.createdAt));
  const ids = rows.flatMap((r) => [r.submittedBy, r.decidedBy, r.caseAssociateId, r.createdBy]);
  const names = await users.names(tx, [...new Set(ids.filter((x): x is string => !!x))]);
  const name = (id: string | null) => (id ? (names[id] ?? 'Unknown user') : null);
  const agreements = rows.map((r) => ({
    ...r,
    workerName: name(r.submittedBy ?? r.createdBy),
    caseAssociateName: name(r.caseAssociateId),
    decidedByName: name(r.decidedBy),
    approvedOn: r.status === 'approved' ? (r.decidedAt?.toISOString() ?? null) : null,
  }));
  return { agreement: agreements[0] ?? null, agreements };
}

/**
 * The service agreement (increment 93; CJAMS Service agreement tab): the family worker records the
 * agreement date, signature, family members and collaterals who took part, and why the family came
 * to the agency's attention, then sends it to a supervisor (chosen or the case supervisor), who
 * approves or returns it. A new agreement can follow an approved one. Audited.
 */
@Injectable()
export class ServiceAgreementService implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
  ) {}

  onModuleInit(): void {
    this.registry.register({ kinds: [KIND], decide: (tx, r, d, n, a) => this.decide(tx, r, d, n, a) });
  }

  save(
    actor: ActorContext,
    caseId: string,
    input: AgreementInput,
    caps: readonly string[],
    expectedVersion?: number,
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadCase(tx, caseId);
      assertFamilyWorker(row, actor.userId, caps);
      if (row.status !== 'open') throw new InvalidTransitionError('The case is not open.');
      const onCase = new Set((await members(tx, caseId)).map((m) => m.personId));
      if (input.familyMemberIds.some((id) => !onCase.has(id)))
        throw new ValidationError('Choose family members who are on the case.');
      // Increment 156 (CJAMS Participant › Collateral): collaterals are persons on the case.
      if ((input.collateralIds ?? []).some((id) => !onCase.has(id)))
        throw new ValidationError('Choose collaterals who are on the case.');
      await this.checkAssociate(tx, input.caseAssociateId);
      if (input.signatureObtained && !input.signedOn) {
        const message = 'Give the date the agreement was signed.';
        throw new ValidationError(message, [{ field: 'signedOn', code: 'REQUIRED', message }]);
      }
      const current = await agreementOf(tx, caseId);
      // If-Match names the version of the agreement the worker opened; increment 142: 0 when there
      // was none, so a second first-save is a conflict.
      assertVersion(current?.version ?? 0, expectedVersion, 'service agreement');
      const values = {
        ...input,
        signedOn: input.signedOn ?? null,
        collateral: input.collateral ?? null,
        collateralIds: input.collateralIds ?? [],
        caseAssociateId: input.caseAssociateId ?? null,
      };
      if (current && (current.status === 'draft' || current.status === 'returned')) {
        const [saved] = await tx.db
          .update(serviceAgreement)
          .set({ ...values, version: current.version + 1, updatedBy: actor.userId, updatedAt: tx.now })
          .where(and(eq(serviceAgreement.id, current.id), eq(serviceAgreement.version, current.version)))
          .returning({ id: serviceAgreement.id });
        if (!saved) throw new ConcurrencyConflictError('Someone else changed this agreement. Reload it.');
      } else if (current?.status === 'submitted')
        throw new InvalidTransitionError('The agreement is with the supervisor.');
      else
        await tx.db.insert(serviceAgreement).values({
          ...values,
          agencyId: actor.agencyId,
          caseId,
          status: 'draft',
          createdBy: actor.userId,
          updatedBy: actor.userId,
        });
      await tx.audit({
        action: 'casework.agreement-saved',
        entityType: SERVICE_CASE_RECORD,
        entityId: caseId,
        after: input,
      });
      return { id: caseId };
    });
  }

  submit(actor: ActorContext, caseId: string, supervisorId: string | undefined, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadCase(tx, caseId);
      assertFamilyWorker(row, actor.userId, caps);
      const current = await agreementOf(tx, caseId);
      if (!current || (current.status !== 'draft' && current.status !== 'returned'))
        throw new InvalidTransitionError('Record the agreement first.');
      await checkSupervisor(tx, this.users, actor.userId, supervisorId);
      await tx.db
        .update(serviceAgreement)
        .set({
          status: 'submitted',
          submittedBy: actor.userId,
          submittedAt: tx.now,
          updatedBy: actor.userId,
          updatedAt: tx.now,
        })
        .where(eq(serviceAgreement.id, current.id));
      const due = await caseworkHours(tx, this.defs, 'agreement-approval');
      await this.approvals.submit(tx, {
        subjectType: RECORD,
        subjectId: current.id,
        recordType: SERVICE_CASE_RECORD,
        recordId: caseId,
        kind: KIND,
        title: `Service agreement · ${row.caseNumber}`,
        summary: 'Service agreement submitted',
        dueAt: addHours(tx.now, due.hours),
        assignedTo: supervisorId ?? null,
      });
      await tx.audit({
        action: 'casework.agreement-submitted',
        entityType: SERVICE_CASE_RECORD,
        entityId: caseId,
        after: { supervisorId },
      });
      return { id: caseId };
    });
  }

  /** Increment 156 ("Select Case Associate"): a staff member who works service cases, or none. */
  private async checkAssociate(tx: Tx, userId: string | null | undefined): Promise<void> {
    if (!userId) return;
    if (!(await this.users.withCapability(tx, 'casework.case.use')).some((u) => u.id === userId)) {
      const message = 'Choose a case associate who works service cases.';
      throw new ValidationError(message, [{ field: 'caseAssociateId', code: 'INVALID', message }]);
    }
  }

  private async decide(
    tx: Tx,
    request: PendingApproval,
    decision: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ) {
    // The worker who sent the agreement cannot approve it (PR3).
    if (decision === 'approve' && request.submittedBy === actor.userId)
      throw new ForbiddenError('You sent this agreement; another supervisor approves it.');
    await tx.db
      .update(serviceAgreement)
      .set({
        status: decision === 'approve' ? 'approved' : 'returned',
        decidedBy: actor.userId,
        decidedAt: tx.now,
        decisionNote: note ?? null,
        updatedBy: actor.userId,
        updatedAt: tx.now,
      })
      .where(eq(serviceAgreement.id, request.subjectId));
    await tx.audit({
      action: decision === 'approve' ? 'casework.agreement-approved' : 'casework.agreement-returned',
      entityType: SERVICE_CASE_RECORD,
      entityId: request.recordId,
      after: { agreementId: request.subjectId, note },
    });
  }
}

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const AgreementBody = z.object({
  agreementOn: date,
  signatureObtained: z.boolean(),
  signedOn: date.nullable().optional(),
  // Increment 156 (CJAMS "Family Member*"): at least one family member takes part.
  familyMemberIds: z.array(z.string().uuid()).min(1, 'Please select Family Member').max(30),
  collateral: z.string().trim().max(2000).nullable().optional(),
  collateralIds: z.array(z.string().uuid()).max(30).optional(),
  caseAssociateId: z.string().uuid().nullable().optional(),
  // Increment 181: the worker reads the field's name, not the validator's wording.
  reason: z
    .string()
    .trim()
    .min(10, 'Please enter why the family came to the attention of the agency (at least 10 characters)')
    .max(20000),
});
type AgreementInput = z.infer<typeof AgreementBody>;
const SubmitBody = z.object({ supervisorId: z.string().uuid().optional() });

/** The service agreement (increment 93). */
@Controller('casework')
export class ServiceAgreementController {
  constructor(private readonly agreements: ServiceAgreementService) {}

  @Put('cases/:id/agreement')
  @RequirePermission('casework.case.use', 'use')
  save(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const input = parseBody(AgreementBody, b);
    return this.agreements.save(a, id, input, capabilitiesOf(p.permissions), parseIfMatch(ifMatch));
  }

  @Post('cases/:id/agreement/submit')
  @RequirePermission('casework.case.use', 'use')
  submit(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.agreements.submit(
      a,
      id,
      parseBody(SubmitBody, b ?? {}).supervisorId,
      capabilitiesOf(p.permissions),
    );
  }
}
