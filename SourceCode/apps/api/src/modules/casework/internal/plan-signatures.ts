import { ForbiddenError, ValidationError } from '@ccwis/contracts';
import { planSignature } from '@ccwis/db';
import { Body, Controller, Inject, Injectable, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import {
  CurrentActor,
  CurrentPrincipal,
  type Principal,
  TENANT_CALENDAR,
  type TenantCalendar,
} from '../../platform/platform.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { APPROVAL_QUEUE, type ApprovalQueue } from '../../workflow/workflow.api.js';
import {
  assertFamilyWorker,
  loadCase,
  loadPlan,
  members,
  type ServiceCaseRow,
  type ServicePlanRow,
} from './casework.store.js';

/** Increment 151: whether this supervisor may capture signatures on the pending version. */
export async function supervisorMaySign(
  tx: Tx,
  approvals: ApprovalQueue,
  row: ServiceCaseRow,
  plan: ServicePlanRow,
  userId: string,
  caps: readonly string[],
): Promise<boolean> {
  if (plan.status !== 'submitted' || !caps.includes('casework.case.approve')) return false;
  const pending = await approvals.pendingFor(tx, plan.id);
  if (!pending || pending.submittedBy === userId) return false;
  return pending.assignedTo ? pending.assignedTo === userId : row.supervisorId === userId;
}

/** A plan version's signatures, oldest first; the drawn image stays on the server. */
export async function planSignaturesOf(tx: Tx, planId: string) {
  const rows = await tx.db
    .select()
    .from(planSignature)
    .where(and(eq(planSignature.planId, planId), isNull(planSignature.deletedAt)))
    .orderBy(asc(planSignature.createdAt));
  return rows.map((r) => ({
    id: r.id,
    signerType: r.signerType,
    personId: r.personId,
    name: r.name,
    signedOn: r.signedOn,
    method: r.method,
    drawn: Boolean(r.drawnImage),
    uploadedReference: r.uploadedReference,
    comments: r.comments,
  }));
}

/** Increment 237: the visitation plan moved to visitation-plan.ts; the case view still reads it here. */
export { visitationPlansOf } from './visitation-plan.js';

/**
 * Plan version signatures and visitation plans, CJAMS parity (increment 95; In-Home Services
 * training video). The family worker records who signed a plan version and how (drawn on the pad,
 * a signed copy uploaded, refused or unavailable) — on any version, as signatures often follow
 * approval — and each child's visitation plan. Audited; the drawn image is never audited.
 */
@Injectable()
export class PlanSignaturesService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
  ) {}

  /**
   * Increment 151 (CJAMS Signature List, v3 34m22s–34m44s): the supervisor reviewing a pending
   * (submitted) version captures signatures on it too — the one it was sent to, or the case
   * supervisor when it was sent to no one in particular.
   */
  signAsSupervisor(actor: ActorContext, planId: string, input: SignatureInput, caps: readonly string[]) {
    return this.record(actor, planId, input, async (tx, plan) => {
      const row = await loadCase(tx, plan.caseId);
      if (row.status !== 'open') fail('caseId', 'The case is not open.');
      if (!(await supervisorMaySign(tx, this.approvals, row, plan, actor.userId, caps)))
        throw new ForbiddenError(
          'Only the supervisor reviewing this pending version can capture signatures.',
        );
    });
  }

  sign(actor: ActorContext, planId: string, input: SignatureInput, caps: readonly string[]) {
    return this.record(actor, planId, input, (tx, plan) => this.openCase(tx, plan.caseId, actor, caps));
  }

  private record(
    actor: ActorContext,
    planId: string,
    input: SignatureInput,
    allowed: (tx: Tx, plan: ServicePlanRow) => Promise<void>,
  ) {
    return this.uow.run(actor, async (tx) => {
      const plan = await loadPlan(tx, planId);
      await allowed(tx, plan);
      await assertCodes(tx, this.codes, [
        { field: 'signerType', table: 'plan-signer-type', value: input.signerType },
        { field: 'method', table: 'signature-method', value: input.method },
      ]);
      if (input.signedOn > (await this.calendar.today(tx)))
        fail('signedOn', 'The date cannot be in the future.');
      if (input.method === 'drawn' && !input.drawnImage) fail('drawnImage', 'Draw the signature on the pad.');
      if (input.method === 'uploaded' && !input.uploadedReference)
        fail('uploadedReference', 'Say where the signed copy is filed.');
      if (input.personId) await this.onCase(tx, plan.caseId, input.personId);
      const [row] = await tx.db
        .insert(planSignature)
        .values({
          agencyId: actor.agencyId,
          caseId: plan.caseId,
          planId,
          signerType: input.signerType,
          personId: input.personId ?? null,
          name: input.name,
          signedOn: input.signedOn,
          method: input.method,
          drawnImage: input.method === 'drawn' ? (input.drawnImage ?? null) : null,
          uploadedReference: input.method === 'uploaded' ? (input.uploadedReference ?? null) : null,
          comments: input.comments ?? null,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning({ id: planSignature.id });
      const { drawnImage: _, ...audited } = input;
      await tx.audit({
        action: 'casework.plan-signature-added',
        entityType: SERVICE_CASE_RECORD,
        entityId: plan.caseId,
        after: { planId, versionNo: plan.versionNo, ...audited },
      });
      return { id: row!.id };
    });
  }

  private async openCase(tx: Tx, caseId: string, actor: ActorContext, caps: readonly string[]) {
    const row = await loadCase(tx, caseId);
    assertFamilyWorker(row, actor.userId, caps);
    if (row.status !== 'open') fail('caseId', 'The case is not open.');
  }

  private async onCase(tx: Tx, caseId: string, personId: string) {
    if (!(await members(tx, caseId)).some((m) => m.personId === personId))
      fail('personId', 'Choose someone on the case.');
  }
}

function fail(field: string, message: string): never {
  throw new ValidationError(message, [{ field, code: 'INVALID', message }]);
}
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const code = z.string().trim().min(1).max(64);
const SignatureBody = z.object({
  signerType: code,
  personId: z.string().uuid().optional(),
  name: z.string().trim().min(2).max(200),
  signedOn: date,
  method: code,
  drawnImage: z
    .string()
    .max(200_000)
    .regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/)
    .optional(),
  uploadedReference: z.string().trim().max(500).optional(),
  comments: z.string().trim().max(2000).optional(),
});
type SignatureInput = z.infer<typeof SignatureBody>;
/** Plan version signatures and visitation plans (increment 95). */
@Controller('casework')
export class PlanSignaturesController {
  constructor(private readonly service: PlanSignaturesService) {}

  @Post('plans/:planId/signatures')
  @RequirePermission('casework.case.use', 'use')
  sign(
    @Param('planId', ParseUUIDPipe) planId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.service.sign(a, planId, parseBody(SignatureBody, b), capabilitiesOf(p.permissions));
  }

  /** Increment 151: the supervisor captures signatures on the pending version (CJAMS). */
  @Post('plans/:planId/supervisor-signatures')
  @RequirePermission('casework.case.approve', 'use')
  signAsSupervisor(
    @Param('planId', ParseUUIDPipe) planId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.service.signAsSupervisor(
      a,
      planId,
      parseBody(SignatureBody, b),
      capabilitiesOf(p.permissions),
    );
  }
}
