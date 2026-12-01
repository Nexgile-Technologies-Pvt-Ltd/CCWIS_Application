import { InvalidTransitionError, NotFoundError } from '@ccwis/contracts';
import { signature, signatureEnvelope } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { assertCanReadCase, SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { DOCUMENT_DIRECTORY, type DocumentDirectory } from '../../documents/documents.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { ESIGN_RECORD } from '../esign.api.js';

/**
 * The signature certificate of an executed envelope (increment 76, Q70-1): a printable page for
 * court that names the document and its SHA-256 hash, the child and case, each signer with role,
 * method, identity check, attestation, time and the hash they signed, who captured each signature,
 * and who executed the envelope and when. The stored file is re-verified against its hash as the
 * certificate is produced, and every view is audited.
 */
@Injectable()
export class EsignCertificate {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(DOCUMENT_DIRECTORY) private readonly documents: DocumentDirectory,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
  ) {}

  certificate(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const [env] = await tx.db.select().from(signatureEnvelope).where(eq(signatureEnvelope.id, id));
      if (!env) throw new NotFoundError('Envelope not found');
      const ctx = await this.cases.context(tx, env.caseId);
      assertCanReadCase(ctx, actor, caps, { granted: await this.cases.hasReadGrant(tx, env.caseId, caps) });
      if (env.status !== 'executed' || !env.executedAt)
        throw new InvalidTransitionError('A certificate is issued only for an executed envelope.');

      const signers = await tx.db
        .select()
        .from(signature)
        .where(eq(signature.envelopeId, id))
        .orderBy(asc(signature.position));
      const document = await this.documents.facts(tx, env.documentId);
      // Increment 161: the envelope's version, which a newer version never replaces.
      const unchanged = await this.documents.verify(tx, env.documentId, env.documentSha256);
      const versionNumber = await this.documents.versionOf(tx, env.documentId, env.documentSha256);
      const [child] = await this.persons.summaries(tx, [env.childPersonId]);
      const userIds = [env.executedBy, ...signers.map((s) => s.capturedBy)].filter((x): x is string =>
        Boolean(x),
      );
      const names = await this.users.names(tx, [...new Set(userIds)]);
      const label = async (table: string, key: string | null) =>
        key ? ((await this.codes.values(tx, table)).find((v) => v.key === key)?.label ?? key) : null;

      const out = {
        envelopeId: env.id,
        title: env.title,
        caseNumber: ctx.caseNumber,
        child: child
          ? { name: `${child.givenName} ${child.familyName}`, personNumber: child.personNumber }
          : null,
        document: { title: document.title, sha256: env.documentSha256, unchanged, versionNumber },
        sentAt: env.sentAt?.toISOString() ?? null,
        executedAt: env.executedAt.toISOString(),
        executedBy: env.executedBy ? (names[env.executedBy] ?? '') : '',
        signers: [] as object[],
        issuedAt: tx.now.toISOString(),
        issuedBy: (await this.users.names(tx, [actor.userId]))[actor.userId] ?? '',
      };
      for (const s of signers)
        out.signers.push({
          position: s.position,
          role: await label('signer-role', s.role),
          name: s.name,
          status: s.status,
          method: s.method,
          typedName: s.typedName,
          drawnImage: s.drawnImage,
          identityCheck: await label('signature-identity-check', s.identityCheck),
          attested: s.attested,
          signedAt: s.signedAt?.toISOString() ?? null,
          signedSha256: s.signedSha256,
          hashMatches: s.signedSha256 === env.documentSha256,
          capturedBy: s.capturedBy ? (names[s.capturedBy] ?? '') : '',
        });
      await tx.audit({
        action: 'esign.certificate-issued',
        entityType: ESIGN_RECORD,
        entityId: id,
        after: { unchanged },
      });
      return out;
    });
  }
}
