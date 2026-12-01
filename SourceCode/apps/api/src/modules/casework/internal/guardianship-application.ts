import {
  type AccessLevel,
  ConcurrencyConflictError,
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '@ccwis/contracts';
import { type GapSignature, guardianship } from '@ccwis/db';
import type { FormResponse } from '@ccwis/engine-forms';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { satisfies, USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import {
  DOCUMENT_DIRECTORY,
  DOCUMENT_SUBJECTS,
  type DocumentDirectory,
} from '../../documents/documents.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { PERSON_SENSITIVE_READ } from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { PROVIDER_DIRECTORY, type ProviderDirectory } from '../../provider/provider.api.js';
import {
  APPROVAL_QUEUE,
  type ApprovalQueue,
  DEFINITION_READER,
  type DefinitionReader,
} from '../../workflow/workflow.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { currentPlacement } from './adoption-checks.js';
import { assertCanRead, assertFamilyWorker, loadCase } from './casework.store.js';
import { GuardianshipSteps } from './guardianship-steps.js';
import { activeRemovals } from './removal.store.js';
import { validatedForm } from './validated-form.js';

type Row = typeof guardianship.$inferSelect;
export type GapSigner = 'primary' | 'secondary' | 'director';
export const GAP_SIGNERS: readonly GapSigner[] = ['primary', 'secondary', 'director'];
const FORM = 'casework.gap-application';
const KIND = 'casework.gap-application';
const STRUCTURES = 'casework.gap-placement-structures';
const ESIGN = 'esign.settings';
const MAX_DRAWN = 200_000;
const PNG = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;

/** One guardian of the identity block (GAP1-18): from the provider product's household. */
export interface GapGuardian {
  readonly position: 'primary' | 'secondary';
  readonly providerRefId: string;
  readonly providerId: string;
  readonly providerName: string;
  readonly address: string | null;
  readonly county: string | null;
  readonly name: string | null;
  readonly birthDate: string | null;
  /** The last four digits only; the full number through the audited reveal. */
  readonly ssnLast4: string | null;
}

export interface GapIdentity {
  /** chosen: the worker chose the provider; placement: filled in from the current placement. */
  readonly source: 'chosen' | 'placement' | null;
  readonly placement: { readonly structure: string | null; readonly allowed: boolean } | null;
  readonly primary: GapGuardian | null;
  readonly secondary: GapGuardian | null;
}

export interface SignatureInput {
  readonly method: 'typed' | 'drawn';
  readonly typedName: string;
  readonly drawnImage?: string | undefined;
}

const fail = (field: string, message: string, code = 'INVALID') =>
  new ValidationError(message, [{ field, code, message }]);

/**
 * Increment 269 (GAP1-18…1-24, 1-28, 1-29, 1-32, 1-44, 1-46; GAP2-5): the guardianship application
 * around its configurable form —
 * - the guardians from the child's current approved placement when its structure allows guardianship
 *   assistance (`casework.gap-placement-structures`): the provider's first caregiver is the primary
 *   guardian (the applicant), its second the secondary (the co-applicant); else the worker searches
 *   for the provider. Date of birth, the SSN's last four (the full number only with the identifier
 *   reveal permission, audited), provider ID and address with county;
 * - the signatures of the primary guardian, guardian two and the director or designee, typed or drawn
 *   (D-1), stored on the guardianship;
 * - what sending needs (every acknowledgement, the dates, the relationships, and the primary guardian's
 *   and the director's signatures unless signed on paper), the signed copy uploaded only after
 *   sending, and its approval history (Review / Approved / Denied).
 */
@Injectable()
export class GuardianshipApplication {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly steps: GuardianshipSteps,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(DOCUMENT_DIRECTORY) private readonly documents: DocumentDirectory,
  ) {}

  /** The guardians: the worker's choice, else the current placement's provider when its structure allows. */
  async identity(tx: Tx, row: Row): Promise<GapIdentity> {
    const placed = await currentPlacement(tx, row.caseId, row.childPersonId);
    const structure = placed ? String((placed.details as Record<string, unknown>)['structure'] ?? '') : '';
    // Increments 269/270: one table decides from the structure and the AFCARS setting.
    const allowed = placed
      ? (await this.defs.decide(tx, STRUCTURES, { structure, setting: placed.setting })).outputs[0]?.[
          'allowed'
        ] === true
      : false;
    const primaryId = row.guardianProviderId ?? (allowed && placed ? placed.providerRefId : null);
    const source = row.guardianProviderId ? 'chosen' : primaryId ? 'placement' : null;
    const secondaryId = row.secondaryProviderId ?? primaryId;
    const guardian = async (
      providerId: string | null,
      caregiver: number,
      position: 'primary' | 'secondary',
    ): Promise<GapGuardian | null> => {
      if (!providerId) return null;
      const provider = await this.providers.get(tx, providerId);
      const [household] = await this.providers.households(tx, [providerId]);
      const m = (household?.members ?? []).find((x) => x.caregiverPosition === caregiver && !x.toOn);
      if (!m && position === 'secondary') return null;
      return {
        position,
        providerRefId: provider.id,
        providerId: provider.externalId,
        providerName: provider.name,
        address: provider.address,
        county: provider.county,
        name: m ? [m.givenName, m.familyName].filter(Boolean).join(' ') || null : null,
        birthDate: m?.birthDate ?? null,
        ssnLast4: m?.ssnLast4 ?? null,
      };
    };
    return {
      source,
      placement: placed ? { structure: structure || null, allowed } : null,
      primary: await guardian(primaryId, 1, 'primary'),
      secondary: await guardian(secondaryId, secondaryId === primaryId ? 2 : 1, 'secondary'),
    };
  }

  /** What the Application step shows besides the form (GAP1-18, 1-22…1-24, 1-28). */
  async view(tx: Tx, row: Row) {
    const saves = (await this.responses.list(tx, 'casework.guardianship', row.id)).filter(
      (r) => r.formKey === FORM,
    );
    const requests = (await this.approvals.historyFor(tx, [row.caseId]))
      .filter((h) => h.kind === KIND && h.subjectId === row.id)
      .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
    const ids = [
      ...saves.map((s) => s.completedBy),
      ...requests.flatMap((r) => [r.submittedBy, ...(r.decidedBy ? [r.decidedBy] : [])]),
    ];
    const names = await this.users.names(tx, [...new Set(ids)]);
    const who = (id: string | null) => (id ? (names[id] ?? 'Unknown user') : null);
    const pending = requests.find((r) => r.status === 'pending');
    const [removal] = (await activeRemovals(tx, row.caseId)).filter(
      (r) => r.childPersonId === row.childPersonId,
    );
    return {
      identity: await this.identity(tx, row),
      signatures: row.applicationSignatures,
      updatedBy: saves.length ? who(saves[saves.length - 1]!.completedBy) : null,
      /** GAP1-22: files are accepted once the application was sent for approval. */
      documentsOpen: row.applicationStatus !== 'none',
      /** The child's open removal, for the provider search (the placement search's criteria). */
      searchRemovalId: removal?.id ?? null,
      pending: pending
        ? { id: pending.id, version: pending.version ?? 0, submittedBy: pending.submittedBy }
        : null,
      history: requests.map((r) => ({
        id: r.id,
        requestedAt: r.submittedAt,
        requestedBy: who(r.submittedBy),
        status: r.status,
        decidedAt: r.decidedAt,
        decidedBy: who(r.decidedBy),
        note: r.note,
      })),
    };
  }

  /** Search Provider (GAP1-19): the worker chooses the guardians' provider(s). */
  chooseGuardians(
    actor: ActorContext,
    id: string,
    input: { primaryProviderId: string; secondaryProviderId?: string | null | undefined },
    caps: readonly string[],
    expected?: number,
  ) {
    return this.work(actor, id, caps, async (tx, row) => {
      assertVersion(row.version, expected, 'guardianship');
      await this.assertEditable(tx, row);
      await this.providers.get(tx, input.primaryProviderId);
      if (input.secondaryProviderId) await this.providers.get(tx, input.secondaryProviderId);
      const secondary =
        input.secondaryProviderId && input.secondaryProviderId !== input.primaryProviderId
          ? input.secondaryProviderId
          : null;
      await this.audit(tx, row.caseId, 'casework.gap-guardians-chosen', {
        guardianshipId: id,
        primaryProviderId: input.primaryProviderId,
        secondaryProviderId: secondary,
      });
      return this.update(tx, row, {
        guardianProviderId: input.primaryProviderId,
        secondaryProviderId: secondary,
      });
    });
  }

  /** The guardians' provider stays the one the application was saved with (pinned on save). */
  async pinGuardians(tx: Tx, row: Row): Promise<Partial<Row>> {
    if (row.guardianProviderId) return {};
    const identity = await this.identity(tx, row);
    return identity.primary ? { guardianProviderId: identity.primary.providerRefId } : {};
  }

  /** A signature on the pad or typed (D-1), before the application is sent. */
  sign(actor: ActorContext, id: string, signer: GapSigner, input: SignatureInput, caps: readonly string[]) {
    return this.work(actor, id, caps, async (tx, row) => {
      await this.assertEditable(tx, row);
      const methods = String(
        (await this.defs.decide(tx, ESIGN, { setting: 'methods' })).outputs[0]?.['value'] ?? 'typed,drawn',
      ).split(',');
      if (!methods.includes(input.method))
        throw fail('method', `The agency accepts ${methods.join(' or ')} signatures.`);
      const identity = await this.identity(tx, row);
      if (signer === 'secondary' && !identity.secondary)
        throw fail('signer', 'There is no secondary guardian to sign.');
      const typed = input.typedName.trim();
      if (typed.length < 2) throw fail('typedName', 'Type the signer’s name.', 'REQUIRED');
      const expectedName = signer === 'director' ? null : identity[signer]?.name;
      if (expectedName && typed.toLowerCase() !== expectedName.toLowerCase())
        throw fail('typedName', `Type the guardian’s name as recorded: ${expectedName}.`);
      if (input.method === 'drawn' && !PNG.test(input.drawnImage ?? ''))
        throw fail('drawnImage', 'Draw the signature.', 'REQUIRED');
      if ((input.drawnImage?.length ?? 0) > MAX_DRAWN)
        throw fail('drawnImage', 'The drawn signature is too large.');
      const signature: GapSignature = {
        method: input.method,
        typedName: typed,
        dataUrl: input.method === 'drawn' ? input.drawnImage! : null,
        capturedAt: tx.now.toISOString(),
        capturedBy: actor.userId,
      };
      await this.audit(tx, row.caseId, 'casework.gap-application-signed', {
        guardianshipId: id,
        signer,
        method: input.method,
      });
      return this.update(tx, row, {
        applicationSignatures: { ...row.applicationSignatures, [signer]: signature },
      });
    });
  }

  clearSignature(actor: ActorContext, id: string, signer: GapSigner, caps: readonly string[]) {
    return this.work(actor, id, caps, async (tx, row) => {
      await this.assertEditable(tx, row);
      const { [signer]: _removed, ...rest } = row.applicationSignatures;
      await this.audit(tx, row.caseId, 'casework.gap-application-signature-cleared', {
        guardianshipId: id,
        signer,
      });
      return this.update(tx, row, { applicationSignatures: rest });
    });
  }

  /** The guardian's full SSN, for staff who may reveal identifiers; audited (GAP1-18). */
  revealSsn(
    actor: ActorContext,
    id: string,
    position: 'primary' | 'secondary',
    permissions: ReadonlyMap<string, AccessLevel> | undefined,
    caps: readonly string[],
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id);
      await assertCanRead(tx, await loadCase(tx, row.caseId), actor, caps);
      if (!satisfies(permissions?.get(PERSON_SENSITIVE_READ), 'read'))
        throw new ForbiddenError('You cannot see this number in full.');
      const identity = await this.identity(tx, row);
      const g = identity[position];
      if (!g) throw new NotFoundError('There is no such guardian.');
      const caregiver =
        position === 'secondary' && g.providerRefId === identity.primary?.providerRefId ? 2 : 1;
      const value = (await this.providers.memberSsn?.(tx, g.providerRefId, caregiver)) ?? null;
      if (!value) throw new NotFoundError('No social security number is recorded.');
      await this.audit(tx, row.caseId, 'casework.gap-guardian-ssn-revealed', {
        guardianshipId: id,
        position,
      });
      return { value };
    });
  }

  /**
   * Sending for approval (GAP1-46): the form is complete (every acknowledgement ticked), the guardians
   * are known, a secondary guardian has a relationship and a date, no date is in the future, and the
   * primary guardian and the director have signed — or the application was signed on paper.
   */
  async assertReady(tx: Tx, row: Row, answers: FormResponse | null): Promise<void> {
    if (!answers) throw fail('form', 'Save the application first.', 'REQUIRED');
    await validatedForm(tx, this.defs, this.codes, FORM, answers);
    const identity = await this.identity(tx, row);
    const today = await this.calendar.today(tx);
    const problems: { field: string; code: string; message: string }[] = [];
    const add = (field: string, code: string, message: string) => problems.push({ field, code, message });
    if (!identity.primary)
      add('primaryGuardian', 'REQUIRED', 'Choose the primary guardian: search for the provider.');
    if (identity.secondary) {
      if (!answers['secondaryRelationship'])
        add('secondaryRelationship', 'REQUIRED', 'Secondary guardian relationship is required');
      if (!answers['secondarySignedOn'])
        add('secondarySignedOn', 'REQUIRED', 'Secondary guardian date is required');
    }
    for (const f of ['planningMeetingOn', 'primarySignedOn', 'secondarySignedOn', 'directorSignedOn'])
      if (typeof answers[f] === 'string' && String(answers[f]) > today)
        add(f, 'IN_FUTURE', 'A date cannot be in the future.');
    if (answers['signedOnPaper'] !== true) {
      const s = row.applicationSignatures;
      if (!s.primary)
        add('primarySignature', 'REQUIRED', 'Add the primary guardian’s signature, or tick Signed on paper.');
      if (!s.director)
        add(
          'directorSignature',
          'REQUIRED',
          'Add the director’s or designee’s signature, or tick Signed on paper.',
        );
    }
    if (problems.length) throw new ValidationError('The application is not ready to send.', problems);
  }

  /** A paper-signed application is approved only once its signed copy is uploaded (GAP1-46). */
  async assertApprovable(tx: Tx, row: Row, answers: FormResponse | null): Promise<void> {
    if (answers?.['signedOnPaper'] !== true) return;
    const ids = await this.documents.idsFor(tx, DOCUMENT_SUBJECTS.gapApplication, row.id);
    for (const docId of ids) if ((await this.documents.facts(tx, docId)).completed) return;
    throw new InvalidTransitionError('Upload the signed application before it is approved.');
  }

  /** Files are added only after the application was sent for approval (GAP1-22). */
  async assertCanAttach(tx: Tx, id: string): Promise<void> {
    const row = await this.load(tx, id);
    if (row.applicationStatus === 'none')
      throw new InvalidTransitionError('Send the application for approval before uploading a file.');
  }

  private async assertEditable(tx: Tx, row: Row): Promise<void> {
    if (['submitted', 'approved'].includes(row.applicationStatus))
      throw new InvalidTransitionError('The application is with the supervisor or already approved.');
    await this.steps.assertOpen(tx, row, 'application');
  }

  private async load(tx: Tx, id: string): Promise<Row> {
    const [row] = await tx.db.select().from(guardianship).where(eq(guardianship.id, id));
    if (!row) throw new NotFoundError('Guardianship not found');
    return row;
  }

  private async update(tx: Tx, current: Row, changes: Partial<Row>) {
    const [row] = await tx.db
      .update(guardianship)
      .set({ ...changes, version: current.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(guardianship.id, current.id), eq(guardianship.version, current.version)))
      .returning();
    if (!row) throw new ConcurrencyConflictError('Someone else changed this guardianship. Reload it.');
    return row;
  }

  private work<T>(
    actor: ActorContext,
    id: string,
    caps: readonly string[],
    fn: (tx: Tx, row: Row) => Promise<T>,
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id);
      assertFamilyWorker(await loadCase(tx, row.caseId), actor.userId, caps);
      if (row.status !== 'planning')
        throw new InvalidTransitionError('This guardianship cannot be changed in its current state.');
      return fn(tx, row);
    });
  }

  private audit(tx: Tx, caseId: string, action: string, after: Record<string, unknown>) {
    return tx.audit({ action, entityType: SERVICE_CASE_RECORD, entityId: caseId, after });
  }
}
