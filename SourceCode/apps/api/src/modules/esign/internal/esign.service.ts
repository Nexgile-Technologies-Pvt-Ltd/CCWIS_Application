import { ForbiddenError, InvalidTransitionError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { signature, signatureEnvelope } from '@ccwis/db';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { asc, desc, eq, inArray } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import {
  assertNotSealedCase,
  CASE_SEALED_READ,
  SERVICE_CASE_RECORD,
  SERVICE_CASES,
  type ServiceCases,
} from '../../casework/casework.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { DOCUMENT_DIRECTORY, type DocumentDirectory } from '../../documents/documents.api.js';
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
  TIMERS,
  type Timers,
} from '../../workflow/workflow.api.js';
import { ESIGN_EVENTS, ESIGN_RECORD } from '../esign.api.js';

const WORKFLOW = 'esign.envelope';
const SETTINGS = 'esign.settings';
const KIND = 'esign.execution';
const REMINDER = 'esign-signatures-outstanding';
/** A drawn signature is a PNG data URL of at most this many characters (about 150 kB). */
const MAX_DRAWN = 200_000;

export interface EnvelopeInput {
  readonly documentId: string;
  readonly childPersonId: string;
  readonly title: string;
  readonly signers: readonly {
    role: string;
    name: string;
    personId?: string | undefined;
    delivery: string;
  }[];
}
export interface SignInput {
  readonly method: 'typed' | 'drawn';
  readonly typedName: string;
  readonly drawnImage?: string | undefined;
  readonly identityCheck: string;
  readonly attested: boolean;
}

type Envelope = typeof signatureEnvelope.$inferSelect;
const bad = (field: string, message: string) =>
  new ValidationError(message, [{ field, code: 'INVALID', message }]);

/**
 * E-signature (Minnesota RFP flow `mn-wf-esignature`; FR1.29, FR8.33; increment 69; D-1 native,
 * D-3 typed and drawn). The family worker makes an envelope for one completed, clean document of the
 * case and one child of the case, with its signers in order; sends it (a reminder timer runs while
 * signatures are outstanding); captures each signature in person with the identity check used, the
 * signer's typed name and an attestation (and a drawn image when drawn). Every signature re-reads the
 * stored file and compares its hash with the one recorded when the envelope was made. When all have
 * signed, the case supervisor executes it from the approvals queue; the executed document is filed.
 */
@Injectable()
export class EsignService implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(DOCUMENT_DIRECTORY) private readonly documents: DocumentDirectory,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    @Inject(TIMERS) private readonly timers: Timers,
  ) {}

  onModuleInit(): void {
    this.registry.register({ kinds: [KIND], decide: (tx, r, d, n, a) => this.decide(tx, r, d, n, a) });
  }

  list(actor: ActorContext, caseId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const ctx = await this.cases.context(tx, caseId);
      // The working list stays with the family worker and supervisor (no oversight); a sealed case
      // also needs the sealed-records permission (increment 135).
      if (ctx.sealed && !caps.includes(CASE_SEALED_READ)) throw new ForbiddenError('This case is sealed.');
      const involved = [ctx.familyWorkerId, ctx.supervisorId].includes(actor.userId);
      if (!involved) throw new ForbiddenError('This case is not assigned to you.');
      const envelopes = await tx.db
        .select()
        .from(signatureEnvelope)
        .where(eq(signatureEnvelope.caseId, caseId))
        .orderBy(desc(signatureEnvelope.createdAt));
      const signers = envelopes.length
        ? await tx.db
            .select()
            .from(signature)
            .where(
              inArray(
                signature.envelopeId,
                envelopes.map((e) => e.id),
              ),
            )
            .orderBy(asc(signature.position))
        : [];
      return {
        canWork: caps.includes('esign.envelope.use') && !ctx.sealed && ctx.familyWorkerId === actor.userId,
        methods: (await this.setting(tx, 'methods')).split(',').filter(Boolean),
        envelopes: envelopes.map((e) => ({
          ...e,
          signers: signers
            .filter((s) => s.envelopeId === e.id)
            .map(({ drawnImage, ...s }) => ({ ...s, drawn: Boolean(drawnImage) })),
        })),
      };
    });
  }

  create(actor: ActorContext, caseId: string, input: EnvelopeInput, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const ctx = await this.familyWorker(tx, actor, caseId, caps);
      // FR8.33: one envelope, one child of this case.
      if (!ctx.members.some((m) => m.personId === input.childPersonId && m.roles.includes('child')))
        throw bad('childPersonId', 'Choose a child of this case.');
      const doc = await this.documents.facts(tx, input.documentId);
      if (doc.subjectType !== SERVICE_CASE_RECORD || doc.subjectId !== caseId)
        throw bad('documentId', 'Choose a document of this case.');
      if (!doc.completed || !doc.sha256 || doc.scanStatus !== 'clean')
        throw bad('documentId', 'The document must be uploaded completely and pass the virus scan first.');
      if (input.signers.length === 0) throw bad('signers', 'Add at least one signer.');
      await assertCodes(tx, this.codes, [
        { field: 'signers.role', table: 'signer-role', value: input.signers.map((s) => s.role) },
        {
          field: 'signers.delivery',
          table: 'signature-delivery',
          value: input.signers.map((s) => s.delivery),
        },
      ]);
      const { definition, version } = await this.defs.currentWorkflow(tx, WORKFLOW);
      const [row] = await tx.db
        .insert(signatureEnvelope)
        .values({
          agencyId: actor.agencyId,
          caseId,
          childPersonId: input.childPersonId,
          documentId: doc.id,
          documentSha256: doc.sha256,
          title: input.title.trim(),
          status: definition.initial,
          workflowVersion: version,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      for (const [i, s] of input.signers.entries())
        await tx.db.insert(signature).values({
          agencyId: actor.agencyId,
          envelopeId: row!.id,
          position: i + 1,
          role: s.role,
          name: s.name.trim(),
          personId: s.personId ?? null,
          delivery: s.delivery,
          status: 'pending',
          createdBy: actor.userId,
          updatedBy: actor.userId,
        });
      await tx.audit({
        action: 'esign.envelope-created',
        entityType: SERVICE_CASE_RECORD,
        entityId: caseId,
        after: { envelopeId: row!.id, documentId: doc.id, sha256: doc.sha256, signers: input.signers.length },
      });
      return row;
    });
  }

  send(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const env = await this.load(tx, id);
      const ctx = await this.familyWorker(tx, actor, env.caseId, caps);
      const next = await this.plan(tx, env, 'send', actor, caps);
      await this.save(tx, env, { status: next, sentAt: tx.now });
      await this.timers.start(tx, {
        recordType: SERVICE_CASE_RECORD,
        recordId: env.caseId,
        key: `${REMINDER}:${env.id}`,
        label: `Signatures outstanding · ${env.title}`,
        dueAt: addHours(tx.now, Number(await this.setting(tx, 'reminder-days')) * 24 || 7 * 24),
        ...(ctx.familyWorkerId ? { ownerUserId: ctx.familyWorkerId } : {}),
        ruleRef: 'esign.settings#reminder-days',
      });
      await tx.publish({
        name: ESIGN_EVENTS.envelopeSent,
        aggregateId: env.id,
        payload: { caseId: env.caseId },
      });
      await tx.audit({
        action: 'esign.envelope-sent',
        entityType: SERVICE_CASE_RECORD,
        entityId: env.caseId,
        after: { envelopeId: id },
      });
      return this.load(tx, id);
    });
  }

  /** An in-person signature captured by the family worker, in signing order. */
  sign(actor: ActorContext, id: string, signerId: string, input: SignInput, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const env = await this.load(tx, id);
      await this.familyWorker(tx, actor, env.caseId, caps);
      if (env.status !== 'out-for-signature')
        throw new InvalidTransitionError('The envelope is not out for signature.');
      const signers = await this.signers(tx, id);
      const next = signers.find((s) => s.status === 'pending');
      const signer = signers.find((s) => s.id === signerId);
      if (!signer) throw new NotFoundError('Signer not found');
      if (signer.id !== next?.id) throw new InvalidTransitionError(`${next?.name ?? 'Nobody'} signs next.`);
      if (signer.delivery !== 'in-person')
        throw new InvalidTransitionError('This signer signs through the portal or by email, not in person.');
      const methods = (await this.setting(tx, 'methods')).split(',');
      if (!methods.includes(input.method))
        throw bad('method', `The agency accepts ${methods.join(' or ')} signatures.`);
      await assertCodes(tx, this.codes, [
        { field: 'identityCheck', table: 'signature-identity-check', value: input.identityCheck },
      ]);
      if (!input.attested) throw bad('attested', 'The signer must confirm the attestation.');
      if (input.typedName.trim().toLowerCase() !== signer.name.toLowerCase())
        throw bad('typedName', `Type the signer's name as recorded: ${signer.name}.`);
      if (
        input.method === 'drawn' &&
        !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(input.drawnImage ?? '')
      )
        throw bad('drawnImage', 'Draw the signature.');
      if ((input.drawnImage?.length ?? 0) > MAX_DRAWN)
        throw bad('drawnImage', 'The drawn signature is too large.');
      // Integrity: the stored file must still be the one the envelope was made for. Increment 161:
      // the envelope's own version, even when a newer version has superseded it since.
      if (!(await this.documents.verify(tx, env.documentId, env.documentSha256)))
        throw new InvalidTransitionError(
          'The document has changed since the envelope was made. Void it and start again.',
        );
      await tx.db
        .update(signature)
        .set({
          status: 'signed',
          method: input.method,
          typedName: input.typedName.trim(),
          drawnImage: input.method === 'drawn' ? input.drawnImage! : null,
          identityCheck: input.identityCheck,
          attested: true,
          signedSha256: env.documentSha256,
          signedAt: tx.now,
          capturedBy: actor.userId,
          updatedBy: actor.userId,
          updatedAt: tx.now,
        })
        .where(eq(signature.id, signerId));
      await tx.audit({
        action: 'esign.signed',
        entityType: SERVICE_CASE_RECORD,
        entityId: env.caseId,
        after: {
          envelopeId: id,
          signerId,
          method: input.method,
          identityCheck: input.identityCheck,
          sha256: env.documentSha256,
        },
      });
      if (signers.every((s) => s.id === signerId || s.status === 'signed'))
        await this.complete(tx, env, actor, caps);
      return this.load(tx, id);
    });
  }

  void(actor: ActorContext, id: string, reason: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const env = await this.load(tx, id);
      await this.familyWorker(tx, actor, env.caseId, caps);
      const next = await this.plan(tx, env, 'void', actor, caps);
      await this.save(tx, env, { status: next, voidReason: reason.trim() });
      await this.timers.satisfy(tx, env.caseId, `${REMINDER}:${env.id}`);
      await this.approvals.cancelFor(tx, env.id);
      await tx.audit({
        action: 'esign.envelope-voided',
        entityType: SERVICE_CASE_RECORD,
        entityId: env.caseId,
        after: { envelopeId: id, reason },
      });
      return this.load(tx, id);
    });
  }

  private async complete(tx: Tx, env: Envelope, actor: ActorContext, caps: readonly string[]) {
    const next = await this.plan(tx, env, 'complete', actor, caps);
    await this.save(tx, env, { status: next });
    await this.timers.satisfy(tx, env.caseId, `${REMINDER}:${env.id}`);
    const ctx = await this.cases.context(tx, env.caseId);
    await this.approvals.submit(tx, {
      subjectType: ESIGN_RECORD,
      subjectId: env.id,
      recordType: SERVICE_CASE_RECORD,
      recordId: env.caseId,
      kind: KIND,
      title: `Execute signed document · ${ctx.caseNumber}`,
      summary: env.title.slice(0, 120),
      dueAt: addHours(tx.now, 72),
    });
  }

  /** The supervisor executes the envelope, or refuses (which voids it). */
  private async decide(
    tx: Tx,
    request: PendingApproval,
    decision: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ) {
    const env = await this.load(tx, request.subjectId);
    const ctx = await this.cases.context(tx, env.caseId);
    assertNotSealedCase(ctx);
    if (ctx.supervisorId !== actor.userId)
      throw new ForbiddenError("Only the case's own supervisor executes its signed documents.");
    const definition = await this.defs.workflowAt(tx, WORKFLOW, env.workflowVersion);
    if (decision === 'approve') {
      assertCanApprove(definition, 'execute', request.submittedBy, actor);
      const next = planTransition(definition, env.status, 'execute', actor).to;
      if (!(await this.documents.verify(tx, env.documentId, env.documentSha256)))
        throw new InvalidTransitionError(
          'The document has changed since it was signed; it cannot be executed.',
        );
      await this.save(tx, env, {
        status: next,
        executedAt: tx.now,
        executedBy: actor.userId,
        decisionNote: note ?? null,
      });
      await tx.publish({
        name: ESIGN_EVENTS.envelopeExecuted,
        aggregateId: env.id,
        payload: { caseId: env.caseId, documentId: env.documentId },
      });
    } else {
      if (!note?.trim()) throw new ValidationError('Give the reason for refusing to execute it.', []);
      const next = planTransition(definition, env.status, 'refuse', actor).to;
      await this.save(tx, env, { status: next, voidReason: note.trim(), decisionNote: note.trim() });
    }
    await tx.audit({
      action: `esign.envelope-${decision === 'approve' ? 'executed' : 'refused'}`,
      entityType: SERVICE_CASE_RECORD,
      entityId: env.caseId,
      after: { envelopeId: env.id, note },
    });
  }

  private async familyWorker(tx: Tx, actor: ActorContext, caseId: string, caps: readonly string[]) {
    const ctx = await this.cases.context(tx, caseId);
    if (!caps.includes('esign.envelope.use') || ctx.familyWorkerId !== actor.userId)
      throw new ForbiddenError('Only the family worker of this case prepares and collects signatures.');
    assertNotSealedCase(ctx);
    return ctx;
  }

  private async plan(tx: Tx, env: Envelope, action: string, actor: ActorContext, caps: readonly string[]) {
    const definition = await this.defs.workflowAt(tx, WORKFLOW, env.workflowVersion);
    return planTransition(definition, env.status, action, { userId: actor.userId, roles: caps }).to;
  }

  /** An esign.settings value (also read by the mobile app's envelopes, field-signatures.ts). */
  async setting(tx: Tx, setting: string): Promise<string> {
    return String((await this.defs.decide(tx, SETTINGS, { setting })).outputs[0]?.['value'] ?? '');
  }

  private signers(tx: Tx, envelopeId: string) {
    return tx.db
      .select()
      .from(signature)
      .where(eq(signature.envelopeId, envelopeId))
      .orderBy(asc(signature.position));
  }

  private async load(tx: Tx, id: string): Promise<Envelope> {
    const [row] = await tx.db.select().from(signatureEnvelope).where(eq(signatureEnvelope.id, id));
    if (!row) throw new NotFoundError('Envelope not found');
    return row;
  }

  private async save(tx: Tx, row: Envelope, changes: Partial<Envelope>) {
    await tx.db
      .update(signatureEnvelope)
      .set({ ...changes, version: row.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(eq(signatureEnvelope.id, row.id));
  }
}
