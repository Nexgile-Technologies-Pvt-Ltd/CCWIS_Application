import type request from 'supertest';
import { expect } from 'vitest';

type Api = () => ReturnType<typeof request>;
type As = (user: string) => Promise<{ Authorization: string }>;
interface Paid {
  id: string;
  paymentNumber: string;
  clientId: string;
  clientName: string;
}

/**
 * Increment 186 (S1 Fin014 r106-107; FD 14 images 11 and 15): the Ancillary Payment Adjustment search
 * by Payment ID, FEIN/Tax ID, Vendor ID, Vendor Name, Client ID and Client Name, paged, and Update
 * Check Status on a paid ancillary payment. Synthetic data only.
 */
export async function ancillarySearch(ctx: { api: Api; as: As; payment: Paid }): Promise<void> {
  const { api, as, payment: p } = ctx;
  expect(p).toMatchObject({
    paymentNumber: expect.stringMatching(/^PMT-\d{2}-\d+$/),
    providerId: 'SYN-PRV-47',
    clientId: expect.stringMatching(/^P-/),
    offsetCents: 0,
    checkStatus: null,
    mailCode: null,
  });
  const search = async (query: string) =>
    (
      await api()
        .get(`/api/v1/finance/ancillary-payments/paid?${query}`)
        .set(await as('finance'))
        .expect(200)
    ).body as { items: { id: string }[]; total: number; page: number; pageSize: number };
  const found = async (query: string) => (await search(query)).items.map((i) => i.id);
  expect(await found(`paymentId=${p.paymentNumber}`)).toEqual([p.id]);
  expect(await found('vendorId=SYN-PRV-47')).toContain(p.id);
  expect(await found('vendorName=foster home cedar')).toContain(p.id);
  expect(await found(`clientId=${p.clientId}`)).toContain(p.id);
  expect(await found(`clientName=${encodeURIComponent(p.clientName.split(' ')[0]!)}`)).toContain(p.id);
  expect((await search('vendorId=SYN-NONE')).total).toBe(0);
  expect((await search('tin=000-00-0999')).total).toBe(0);
  expect(await search('page=2')).toMatchObject({ items: [], page: 2, pageSize: 50 });
  await api()
    .get('/api/v1/finance/ancillary-payments/paid?page=0')
    .set(await as('finance'))
    .expect(422);

  // S1 r102-103: Update Check Status on the paid ancillary payment.
  await api()
    .post(`/api/v1/finance/payments/${p.paymentNumber}/check-status`)
    .set(await as('finance'))
    .send({ checkStatus: 'returned' })
    .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(201));
  const [after] = (await search(`paymentId=${p.paymentNumber}`)).items as unknown as {
    checkStatus: string;
  }[];
  expect(after!.checkStatus).toBe('returned');
}

/** Increment 186 (FD 14 image 11): Service/Structure comes from its list; a reportable one names its type. */
export async function refusesBadDetails(
  adjust: (body: Record<string, unknown>, status?: number) => Promise<unknown>,
): Promise<void> {
  await adjust({ amountCents: 2_000, serviceStructure: 'yacht' }, 422);
  await adjust({ amountCents: 2_000, reportable1099: true }, 422);
}

/** Increment 186 (S1 r120): an adjustment waiting for approval carries its approval for the row. */
export function expectPendingAdjustment(adjustment: unknown, approvalId: string): void {
  expect(adjustment).toMatchObject({
    pendingApproval: { id: approvalId },
    manual: true,
    serviceStructure: 'clothing',
    reportable1099: false,
    type1099: 'not-applicable',
    paymentNumber: null,
  });
}

/** Increment 186 (S1 r120): an approved adjustment is a payment of its own, numbered at approval. */
export function expectAdjustmentPayments(
  adjustments: readonly { paymentNumber: string | null }[],
  paidOn: string,
): void {
  expect(adjustments[0]).toMatchObject({
    paymentNumber: expect.stringMatching(/^PMT-/),
    paidOn,
    pendingApproval: null,
  });
  // A returned adjustment never becomes a payment.
  expect(adjustments[1]!.paymentNumber).toBeNull();
}
