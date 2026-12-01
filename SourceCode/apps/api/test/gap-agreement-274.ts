import type request from 'supertest';
import { expect } from 'vitest';

type Api = () => ReturnType<typeof request>;
type Headers = Promise<Record<string, string>>;

/** A tiny synthetic PNG, as the signature pad sends it. */
export const SYN_SIGNATURE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';

/** Increment 274 (GAP1-34): a complete guardianship agreement, signed on the given day. */
export function completeAgreement(signedOn: string, notifiedOn: string) {
  return {
    agreementType: 'title-iv-e-guardianship',
    signer1SignedOn: signedOn,
    signer2SignedOn: signedOn,
    directorSignedOn: signedOn,
    signedDocumentUploaded: true,
    signatures: {
      signer1: { method: 'drawn', dataUrl: SYN_SIGNATURE },
      director: { method: 'typed', typedName: 'SYN Director Designee' },
    },
    checklistAnswers: {
      tanf: 'yes',
      tanfAmountCents: 25000,
      incomeAgencyNotified: 'yes',
      incomeAgencyNotifiedOn: notifiedOn,
      caregiverToldChildSupport: 'yes',
      childSupportNotified: 'yes',
    },
  };
}

/**
 * Increment 274: the family worker drafts, completes and sends the child's guardianship agreement,
 * and the approver approves it in the inbox (the disclosure checklist waits for it, GAP2-7).
 */
export async function approvedAgreement(
  api: Api,
  worker: () => Headers,
  approve: (kind: string) => Promise<void>,
  caseId: string,
  childPersonId: string,
  signedOn: string,
): Promise<string> {
  const created = await api()
    .post(`/api/v1/finance/cases/${caseId}/subsidy-agreements`)
    .set(await worker())
    .send({ childPersonId, ...completeAgreement(signedOn, signedOn) });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const sent = await api()
    .post(`/api/v1/finance/subsidy-agreements/${created.body.id}/transitions/submit`)
    .set(await worker());
  expect(sent.status, JSON.stringify(sent.body)).toBe(201);
  await approve('finance.subsidy-agreement');
  return created.body.id as string;
}

/**
 * Increment 274 (GAP2-7): after the approved application the agreement is open and the disclosure
 * checklist waits for it (`before`); once the agreement is approved the disclosure opens (`after`).
 */
export function expectAgreementGate(
  view: { steps: { key: string; status: string; lockedReason: string | null }[] },
  when: 'before' | 'after',
): void {
  const map = Object.fromEntries(view.steps.map((x) => [x.key, [x.status, x.lockedReason]]));
  expect(map).toMatchObject(
    when === 'before'
      ? {
          application: ['approved', null],
          agreement: ['not-started', null],
          disclosure: ['not-started', 'Complete the agreement first.'],
        }
      : { agreement: ['approved', null], disclosure: ['not-started', null] },
  );
}
