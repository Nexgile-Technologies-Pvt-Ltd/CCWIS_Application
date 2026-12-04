import { NotFoundError } from '@ccwis/contracts';
import { signature, signatureEnvelope } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import {
  type FieldCommit,
  type FieldEnvelopeSigner,
  type FieldRecord,
  savingRecord,
} from '../../../common/field-work.js';
import { parseBody } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import type { FieldSignatures } from '../esign.api.js';
import { SignBody } from './esign.controller.js';
import { EsignService } from './esign.service.js';

/** Envelopes with signatures still to capture, or all signed and waiting for the supervisor. */
const ON_DEVICE = ['out-for-signature', 'signed'];

/**
 * E-signatures in the CCWIS Field mobile app (ESIGN_FIELD; MOB-SIG-01, MOB-SIG-02). The device gets
 * the envelopes its family worker collects in-person signatures for, and `esign.sign` runs
 * EsignService.sign: signing order, in-person delivery, the agency's methods, the identity check,
 * the attestation, the typed name and the document's hash, exactly as on the web.
 */
@Injectable()
export class EsignFieldWork implements FieldSignatures {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly esign: EsignService,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
  ) {}

  envelopes(actor: ActorContext, caseId: string, caps: readonly string[]): Promise<FieldEnvelopeSigner[]> {
    return this.uow.run(actor, async (tx) => {
      if (!caps.includes('esign.envelope.use')) return [];
      const ctx = await this.cases.context(tx, caseId);
      if (ctx.sealed || ctx.familyWorkerId !== actor.userId) return [];
      const envelopes = await tx.db
        .select()
        .from(signatureEnvelope)
        .where(and(eq(signatureEnvelope.caseId, caseId), inArray(signatureEnvelope.status, ON_DEVICE)))
        .orderBy(desc(signatureEnvelope.createdAt));
      if (!envelopes.length) return [];
      const signers = await tx.db
        .select()
        .from(signature)
        .where(
          inArray(
            signature.envelopeId,
            envelopes.map((e) => e.id),
          ),
        )
        .orderBy(asc(signature.position));
      const methods = (await this.esign.setting(tx, 'methods')).split(',').filter(Boolean);
      return envelopes.flatMap((e) =>
        signers
          .filter((s) => s.envelopeId === e.id)
          .map((s) => ({
            id: e.id,
            signerId: s.id,
            title: e.title,
            documentId: e.documentId,
            sha256: e.documentSha256,
            signerName: s.name,
            status: s.status,
            envelopeStatus: e.status,
            position: s.position,
            role: s.role,
            delivery: s.delivery,
            methods,
          })),
      );
    });
  }

  async sign(
    actor: ActorContext,
    caseId: string,
    signerId: string,
    payload: unknown,
    caps: readonly string[],
    commit: FieldCommit,
  ): Promise<FieldRecord> {
    const input = parseBody(SignBody, payload);
    const envelopeId = await this.uow.run(actor, async (tx) => {
      const [row] = await tx.db
        .select({ envelopeId: signature.envelopeId, caseId: signatureEnvelope.caseId })
        .from(signature)
        .innerJoin(signatureEnvelope, eq(signatureEnvelope.id, signature.envelopeId))
        .where(eq(signature.id, signerId));
      // The device names the case; a signer of another case is not found there.
      if (row?.caseId !== caseId) throw new NotFoundError('Signer not found');
      return row.envelopeId;
    });
    const saved = savingRecord(actor, commit, (tx) => this.read(tx, envelopeId, signerId));
    await this.esign.sign(saved.actor, envelopeId, signerId, input, caps);
    return saved.record();
  }

  /** The signature as the device records it, with its envelope's status after it (signed when last). */
  private async read(tx: Tx, envelopeId: string, signerId: string): Promise<FieldRecord> {
    const [s] = await tx.db
      .select({ version: signature.version })
      .from(signature)
      .where(eq(signature.id, signerId));
    const [e] = await tx.db
      .select({ status: signatureEnvelope.status })
      .from(signatureEnvelope)
      .where(eq(signatureEnvelope.id, envelopeId));
    if (!s || !e) throw new Error(`Signature ${signerId} was not saved`);
    return { id: signerId, version: s.version, envelopeId, envelopeStatus: e.status };
  }
}
