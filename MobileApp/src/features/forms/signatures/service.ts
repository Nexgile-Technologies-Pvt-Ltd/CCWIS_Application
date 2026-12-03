import type { Database, Sql } from '@/core/db/driver';
import * as brief from '@/core/db/repos/briefcase';
import * as outbox from '@/core/db/repos/outbox';
import type { BriefcaseCase, CaseKind } from '@/core/api/types';
import type { ErrorDetail } from '@/core/shared';
import { toZonedIso } from '@/core/util/time';
import { newId, nowIso, type ServiceContext } from '@/services/context';
import { SignBody, type SignInput } from '../schemas/esign';
import type { BriefcaseEnvelope, FormsCaseFields } from '../types';
import * as repo from './repo';

/**
 * In-person e-signatures on the device (MOB-SIG-01, MOB-SIG-02; Spec, tech §6.3 `esign.sign`; BA339,
 * BA449). The family worker captures each signer's signature, in signing order, with the typed name,
 * the identity check and the attestation, and a drawn image when drawn. It works offline for an
 * envelope that reached the device before going offline; CCWIS re-reads the document and compares its
 * hash when the signature syncs, so a changed document is refused (esign.service.ts sign).
 *
 * The command: `recordId` is the signer (the signature row CCWIS writes, which names its envelope) and
 * the payload is exactly SignBody (esign.controller.ts), as the API contract §8.2 states.
 */

/** CCWIS's messages (SourceCode/apps/api/src/modules/esign/internal/esign.service.ts sign). */
export const SIGN_MESSAGES = {
  notOut: 'The envelope is not out for signature.',
  notFound: 'Signer not found',
  signsNext: (name: string | undefined) => `${name ?? 'Nobody'} signs next.`,
  notInPerson: 'This signer signs through the portal or by email, not in person.',
  methods: (methods: readonly string[]) => `The agency accepts ${methods.join(' or ')} signatures.`,
  attest: 'The signer must confirm the attestation.',
  typedName: (name: string) => `Type the signer's name as recorded: ${name}.`,
  draw: 'Draw the signature.',
  tooLarge: 'The drawn signature is too large.',
  /** config.api.ts assertCodes. */
  unknownCode: (v: string) => `Choose a current value; "${v}" is not one.`,
  /** zod-body.ts parseBody. */
  checkFields: 'Check the highlighted fields.',
} as const;

/** esign.service.ts MAX_DRAWN. */
export const MAX_DRAWN = 200_000;
const DRAWN = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;
/** The product default of esign.settings `methods` (packages/model/src/defaults/esign.ts). */
export const DEFAULT_METHODS: readonly ('typed' | 'drawn')[] = ['typed', 'drawn'];

export type SignerStatus = 'signed' | 'sending' | 'attention' | 'next' | 'waiting' | 'elsewhere';

export interface SignerView {
  signerId: string;
  name: string;
  role: string | null;
  delivery: string | null;
  position: number;
  status: SignerStatus;
  capture: Omit<repo.SignatureCapture, 'drawnImage'> | null;
}

export interface EnvelopeView {
  id: string;
  title: string;
  documentId: string;
  sha256: string;
  envelopeStatus: string | null;
  methods: readonly string[];
  signers: SignerView[];
  /** Every in-person signer has signed or is captured: nothing left to do on this device. */
  done: boolean;
}

function envelopeRows(c: BriefcaseCase): readonly BriefcaseEnvelope[] {
  return (c as BriefcaseCase & FormsCaseFields).envelopes ?? [];
}

function grouped(rows: readonly BriefcaseEnvelope[]): Map<string, BriefcaseEnvelope[]> {
  const out = new Map<string, BriefcaseEnvelope[]>();
  rows.forEach((r, i) => {
    const list = out.get(r.id) ?? [];
    list.push({ ...r, position: r.position ?? i + 1 });
    out.set(r.id, list);
  });
  for (const list of out.values()) list.sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  return out;
}

/** Captured on the device and not refused: counts as signed for the order of the next signer. */
const counts = (c: repo.SignatureCapture | undefined) => !!c && (c.state === 'queued' || c.state === 'synced');

function view(signers: readonly BriefcaseEnvelope[], captures: ReadonlyMap<string, repo.SignatureCapture>): EnvelopeView {
  const first = signers[0]!;
  const next = signers.find((s) => s.status !== 'signed' && !counts(captures.get(s.signerId)));
  const out: SignerView[] = signers.map((s) => {
    const capture = captures.get(s.signerId);
    let status: SignerStatus;
    if (s.status === 'signed' || capture?.state === 'synced') status = 'signed';
    else if (capture?.state === 'queued') status = 'sending';
    else if (capture?.state === 'attention') status = 'attention';
    else if (s.delivery && s.delivery !== 'in-person') status = 'elsewhere';
    else status = next?.signerId === s.signerId ? 'next' : 'waiting';
    const { drawnImage: _image, ...rest } = capture ?? ({} as repo.SignatureCapture);
    return {
      signerId: s.signerId,
      name: s.signerName,
      role: s.role ?? null,
      delivery: s.delivery ?? null,
      position: s.position ?? 0,
      status,
      capture: capture ? rest : null,
    };
  });
  return {
    id: first.id,
    title: first.title,
    documentId: first.documentId,
    sha256: first.sha256,
    envelopeStatus: first.envelopeStatus ?? null,
    methods: first.methods ?? DEFAULT_METHODS,
    signers: out,
    done: out.every((s) => s.status === 'signed' || s.status === 'sending' || s.status === 'elsewhere'),
  };
}

async function caseOf(db: Sql, kind: CaseKind, caseId: string): Promise<BriefcaseCase> {
  const c = await brief.getCase(db, kind, caseId);
  if (!c) throw new Error('CASE_NOT_ON_DEVICE');
  return c.data;
}

/** MOB-SIG-02: the envelopes on the device for a case, with each signer's state. */
export async function listEnvelopes(ctx: ServiceContext, kind: CaseKind, caseId: string): Promise<EnvelopeView[]> {
  const c = await caseOf(ctx.db, kind, caseId);
  const captures = new Map((await repo.listForCase(ctx.db, kind, caseId)).map((x) => [x.signerId, x]));
  return [...grouped(envelopeRows(c)).values()].map((signers) => view(signers, captures));
}

export interface CaptureInput {
  caseKind: CaseKind;
  caseId: string;
  envelopeId: string;
  signerId: string;
  method: 'typed' | 'drawn';
  typedName: string;
  drawnImage?: string | null;
  identityCheck: string;
  attested: boolean;
}

export type CaptureResult = { ok: true; commandId: string } | { ok: false; message: string; errors: ErrorDetail[] };

const fail = (message: string, errors: ErrorDetail[] = []): CaptureResult => ({ ok: false, message, errors });
const bad = (field: string, message: string): CaptureResult => fail(message, [{ field, code: 'INVALID', message }]);

/**
 * The device's checks, in CCWIS's order (esign.controller.ts SignBody, then esign.service.ts sign),
 * with CCWIS's messages. The document hash is checked by CCWIS at sync.
 */
async function checkSignature(
  db: Sql,
  input: CaptureInput,
  signers: readonly BriefcaseEnvelope[],
  captures: ReadonlyMap<string, repo.SignatureCapture>,
): Promise<{ ok: true; body: SignInput; signer: BriefcaseEnvelope } | CaptureResult> {
  const parsed = SignBody.safeParse({
    method: input.method,
    typedName: input.typedName,
    ...(input.method === 'drawn' && input.drawnImage ? { drawnImage: input.drawnImage } : {}),
    identityCheck: input.identityCheck,
    attested: input.attested,
  });
  if (!parsed.success)
    return fail(
      SIGN_MESSAGES.checkFields,
      parsed.error.issues.map((i) => ({ field: i.path.join('.'), code: 'INVALID', message: i.message })),
    );
  const body = parsed.data;
  const first = signers[0];
  if (!first) return fail(SIGN_MESSAGES.notFound);
  if (first.envelopeStatus && first.envelopeStatus !== 'out-for-signature') return fail(SIGN_MESSAGES.notOut);
  const signer = signers.find((s) => s.signerId === input.signerId);
  if (!signer) return fail(SIGN_MESSAGES.notFound);
  const next = signers.find((s) => s.status !== 'signed' && !counts(captures.get(s.signerId)));
  if (signer.signerId !== next?.signerId) return fail(SIGN_MESSAGES.signsNext(next?.signerName));
  if (signer.delivery && signer.delivery !== 'in-person') return fail(SIGN_MESSAGES.notInPerson);
  const methods = first.methods ?? DEFAULT_METHODS;
  if (!methods.includes(body.method)) return bad('method', SIGN_MESSAGES.methods(methods));
  const checks = await brief.getRefData(db, 'signature-identity-check');
  if (checks && !checks.values.some((v) => v.key === body.identityCheck)) {
    const message = SIGN_MESSAGES.unknownCode(body.identityCheck);
    return fail('Choose values from the lists.', [{ field: 'identityCheck', code: 'UNKNOWN_CODE', message }]);
  }
  if (!body.attested) return bad('attested', SIGN_MESSAGES.attest);
  if (body.typedName.trim().toLowerCase() !== signer.signerName.toLowerCase()) return bad('typedName', SIGN_MESSAGES.typedName(signer.signerName));
  if (body.method === 'drawn' && !DRAWN.test(body.drawnImage ?? '')) return bad('drawnImage', SIGN_MESSAGES.draw);
  if ((body.drawnImage?.length ?? 0) > MAX_DRAWN) return bad('drawnImage', SIGN_MESSAGES.tooLarge);
  return { ok: true, body: { ...body, typedName: body.typedName.trim() }, signer };
}

/**
 * MOB-SIG-01, MOB-SIG-02: captures one signer's signature on the device and queues `esign.sign`, in one
 * transaction. Works offline. A signer after this one whose capture is still waiting is queued again
 * behind it, so CCWIS always receives the signatures in signing order.
 */
export async function captureSignature(ctx: ServiceContext, input: CaptureInput): Promise<CaptureResult> {
  const c = await caseOf(ctx.db, input.caseKind, input.caseId);
  const signers = grouped(envelopeRows(c)).get(input.envelopeId);
  if (!signers) return fail(SIGN_MESSAGES.notFound);
  const captures = new Map((await repo.listForCase(ctx.db, input.caseKind, input.caseId)).map((x) => [x.signerId, x]));
  // A signer captured and not refused is no longer next: checkSignature refuses a second capture.
  const existing = captures.get(input.signerId);
  const checked = await checkSignature(ctx.db, input, signers, captures);
  if (!('body' in checked)) return checked;
  const now = nowIso(ctx);
  const capturedAt = toZonedIso(ctx.clock.now(), ctx.timeZone);
  const commandId = newId(ctx);
  const index = signers.findIndex((s) => s.signerId === input.signerId);
  const earlier = signers
    .slice(0, index)
    .map((s) => captures.get(s.signerId))
    .filter((x): x is repo.SignatureCapture => !!x && x.state === 'queued');
  await ctx.db.transaction(async (tx) => {
    if (existing) await outbox.markSuperseded(tx, existing.commandId, now);
    let previous = earlier.at(-1)?.commandId ?? null;
    previous = await enqueueSign(ctx, tx, input, checked.body, commandId, previous, capturedAt, now);
    await repo.saveCapture(
      tx,
      {
        signerId: input.signerId,
        envelopeId: input.envelopeId,
        caseKind: input.caseKind,
        caseId: input.caseId,
        method: checked.body.method,
        typedName: checked.body.typedName,
        drawnImage: checked.body.method === 'drawn' ? (checked.body.drawnImage ?? null) : null,
        identityCheck: checked.body.identityCheck,
        attested: checked.body.attested,
        documentSha256: checked.signer.sha256,
        commandId,
        capturedAt,
      },
      now,
    );
    // Later signers captured before this one was fixed: re-queued behind it, in order.
    for (const later of signers.slice(index + 1)) {
      const cap = captures.get(later.signerId);
      if (!cap || cap.state === 'synced') continue;
      const item = await outbox.getItem(tx, cap.commandId);
      if (item && (item.state === 'sending' || item.correlationId !== null) && item.state !== 'attention') continue;
      if (item) await outbox.markSuperseded(tx, item.commandId, now);
      const again = newId(ctx);
      const body: SignInput = {
        method: cap.method,
        typedName: cap.typedName,
        ...(cap.drawnImage ? { drawnImage: cap.drawnImage } : {}),
        identityCheck: cap.identityCheck,
        attested: cap.attested,
      };
      previous = await enqueueSign(ctx, tx, { ...input, signerId: later.signerId }, body, again, previous, capturedAt, now);
      await tx.run(`UPDATE signature_capture SET command_id = ?, state = 'queued', errors = NULL, updated_at = ? WHERE signer_id = ?`, [
        again,
        now,
        later.signerId,
      ]);
    }
  });
  ctx.db.touch('signature_capture', 'outbox');
  ctx.requestSync?.('submit');
  return { ok: true, commandId };
}

async function enqueueSign(
  ctx: ServiceContext,
  tx: Sql,
  input: Pick<CaptureInput, 'caseKind' | 'caseId' | 'signerId'>,
  body: SignInput,
  commandId: string,
  dependsOn: string | null,
  capturedAt: string,
  now: string,
): Promise<string> {
  await outbox.enqueue(tx, {
    commandId,
    type: 'esign.sign',
    caseRef: { kind: input.caseKind, id: input.caseId },
    recordId: input.signerId,
    dependsOn: dependsOn ? [dependsOn] : [],
    payload: body,
    capturedAt,
    clockOffsetMs: ctx.clock.offsetMs(),
    priority: outbox.priorityOf('esign.sign'),
    now,
  });
  return commandId;
}

/**
 * After each pull (MOB-BRF-05): a signature CCWIS holds leaves the device with its case, and its drawn
 * image leaves once the briefcase shows the signer signed or the envelope is no longer on the case.
 * Captures still queued or in Needs attention keep everything, so they can be sent again.
 */
export async function settleAfterPull(db: Database, now: string): Promise<{ pruned: number; images: number }> {
  const pruned = await repo.pruneSyncedWithoutCase(db);
  let images = 0;
  const cases = new Map<string, BriefcaseCase | null>();
  for (const cap of await repo.listSyncedWithImage(db)) {
    const key = `${cap.caseKind}:${cap.caseId}`;
    if (!cases.has(key)) cases.set(key, (await brief.getCase(db, cap.caseKind, cap.caseId))?.data ?? null);
    const c = cases.get(key);
    const row = c ? envelopeRows(c).find((r) => r.id === cap.envelopeId && r.signerId === cap.signerId) : undefined;
    if (row && row.status !== 'signed') continue;
    await repo.forgetSyncedImage(db, cap.signerId, now);
    images += 1;
  }
  if (pruned || images) db.touch('signature_capture');
  return { pruned, images };
}
