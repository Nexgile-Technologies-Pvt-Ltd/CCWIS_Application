import type request from 'supertest';
import { expect } from 'vitest';

type Api = () => ReturnType<typeof request>;
type As = (user: string) => Promise<{ Authorization: string }>;

const status = (n: number) => (r: { status: number; body: unknown }) =>
  expect(r.status, JSON.stringify(r.body)).toBe(n);

/**
 * Increment 187 (FD 14 images 12, 18, 23; FIN-PAY-15, 16, 18, 19, 21), after a maintenance payment
 * was approved: the foster care rates, the client's payment history with its filters, the funding
 * source allocation with the federal share, and the provider payment history. `finance` reads
 * finance; `reader` has no finance access. Synthetic data only.
 */
export async function clientHistoryChecks(ctx: {
  api: Api;
  as: As;
  finance: string;
  reader: string;
  line: {
    childPersonId: string;
    providerRefId: string;
    paymentNumber: string;
    detailNumber: string;
    clientId: string;
    amountCents: number;
    paidOn: string;
  };
}): Promise<void> {
  const { api, as, line } = ctx;
  const get = async (path: string, user = ctx.finance, code = 200) =>
    (
      await api()
        .get(`/api/v1/finance/${path}`)
        .set(await as(user))
        .expect(status(code))
    ).body;

  // FD 14 image 23: rate rows by structure × age band × effective period, with the rate columns.
  const { rates } = await get('rates');
  const current = rates.find((r: { id: string }) => r.id === 'foster-family-relative-6-12-fy26');
  expect(current).toMatchObject({
    rateType: 'room-board-clothing',
    structure: 'foster-family-relative',
    effectiveFrom: '2025-07-01',
    effectiveTo: null,
    minAge: 6,
    maxAge: 12,
    dailyRateCents: 2700,
    monthlyRateCents: 82_080,
    status: 'active',
  });
  expect(rates.find((r: { id: string }) => r.id === 'foster-family-relative-6-12-fy25')).toMatchObject({
    dailyRateCents: 2600,
    status: 'expired',
  });
  expect(rates.some((r: { id: string }) => r.id === 'not-board-rate')).toBe(false);
  await get('rates', ctx.reader, 403);

  // FD 14 image 12: Client Payment History.
  const history = await get(`clients/${line.childPersonId}/payments`);
  expect(history.client).toMatchObject({ clientId: line.clientId });
  expect(history.caseWorkers.length).toBeGreaterThan(0);
  expect(history.payments).toContainEqual(
    expect.objectContaining({
      paymentNumber: line.paymentNumber,
      detailNumber: line.detailNumber,
      paymentType: 'maintenance',
      paymentDate: line.paidOn,
      totalCents: line.amountCents,
    }),
  );
  expect((await get(`clients/${line.childPersonId}/payments?paymentType=flex-fund`)).payments).toEqual([]);
  expect((await get(`clients/${line.childPersonId}/payments?from=2999-01-01`)).payments).toEqual([]);
  await get(`clients/${line.childPersonId}/payments?from=2026-02-01&to=2026-01-01`, ctx.finance, 422);
  await get(`clients/${line.childPersonId}/payments`, ctx.reader, 403);
  await get('clients/0199c000-0000-7000-8000-000000000000/payments', ctx.finance, 404);

  // FD 14 image 18: Funding Source Allocation, the IV-E federal share at the agency's percent.
  const allocation = await get(`clients/${line.childPersonId}/funding-allocations`);
  expect(allocation.federalPercent).toBe(50);
  expect(allocation.allocations).toContainEqual(
    expect.objectContaining({
      paymentDetailId: line.detailNumber,
      fundingSource: 'title-iv-e',
      netCents: line.amountCents,
      federalCents: Math.round(line.amountCents / 2),
      stampingDate: line.paidOn,
      structure: expect.any(String),
    }),
  );

  // FD 14 image 2 PROVIDER PAYMENT HISTORY: summed per Payment ID.
  const provider = await get(`providers/${line.providerRefId}/payments`);
  expect(provider.summary).toContainEqual(
    expect.objectContaining({ paymentNumber: line.paymentNumber, paymentType: 'maintenance' }),
  );
}

/**
 * Increment 187 (FD 14 images 2 and 14; S1 r132, r143; FIN-AR-2, 4, 12, 32): a provider's account
 * shows its provider information, the search its masked tax id, a manual receivable takes Reason in
 * words with optional Notes, and the account's documents follow the finance read rule.
 */
export async function providerAccountChecks(ctx: {
  api: Api;
  as: As;
  providerRefId: string;
  approverId: string;
}): Promise<void> {
  const { api, as } = ctx;
  const account = (
    await api()
      .get(`/api/v1/finance/receivables/providers/${ctx.providerRefId}`)
      .set(await as('finance'))
      .expect(status(200))
  ).body;
  expect(account.information).toMatchObject({
    mailCode: null,
    currentPlacements: expect.any(Number),
    categories: expect.any(Array),
    homePhone: null,
  });
  const [row] = (
    await api()
      .get('/api/v1/finance/receivables/providers?search=cedar')
      .set(await as('finance'))
      .expect(status(200))
  ).body;
  expect(row).toHaveProperty('tinMasked');
  expect(row.mailCode).toBeNull();
  const receivable = (body: Record<string, unknown>, code: number) =>
    as('finance').then((h) =>
      api()
        .post('/api/v1/finance/receivables')
        .set(h)
        .send({
          providerRefId: ctx.providerRefId,
          reason: 'overpayment',
          amountCents: 1_000,
          collectionStatus: 'notice-1-sent',
          approverId: ctx.approverId,
          ...body,
        })
        .expect(status(code)),
    );
  await receivable({ note: '' }, 422);
  const made = (await receivable({ note: 'Paid twice', notes: 'SYN: found at the audit' }, 201)).body;
  expect(made).toMatchObject({ note: 'Paid twice', notes: 'SYN: found at the audit' });
  expect((await receivable({ note: 'Paid twice again' }, 201)).body.notes).toBeNull();

  // FD 14 image 2 Documents tab: finance reads them; a case worker does not.
  const docs = (user: string) =>
    as(user).then((h) =>
      api()
        .get(`/api/v1/documents?subjectType=finance.provider-account&subjectId=${ctx.providerRefId}`)
        .set(h),
    );
  expect((await docs('finance')).status).toBe(200);
  expect((await docs('caseworker')).status).toBe(403);
}

/**
 * Increment 187 (FD 14 image 2 Provider Category; FIN-VEN-7): several categories allowed, from the
 * list; a vendor that provides non-paid community services only is not paid.
 */
export async function vendorCategoryChecks(ctx: {
  api: Api;
  as: As;
  vendorId: string;
  authorizationId: string;
  today: string;
}): Promise<void> {
  const { api, as } = ctx;
  const set = async (categories: string[], code: number) =>
    api()
      .post(`/api/v1/finance/vendors/${ctx.vendorId}/categories`)
      .set(await as('finance'))
      .send({ categories })
      .expect(status(code));
  await set(['yacht-club'], 422);
  await set(['community'], 201);
  await api()
    .post(`/api/v1/finance/purchase-authorizations/${ctx.authorizationId}/payments`)
    .set(await as('finance'))
    .send({
      invoiceNumber: 'SYN-INV-187',
      invoiceOn: ctx.today,
      serviceOn: ctx.today,
      amountCents: 100,
      vendorId: ctx.vendorId,
      paymentMethod: 'check',
    })
    .expect(status(422));
  await set(['vendor', 'community', 'vendor'], 201);
  const vendor = (
    await api()
      .get('/api/v1/finance/vendors')
      .set(await as('finance'))
      .expect(status(200))
  ).body.find((v: { id: string }) => v.id === ctx.vendorId);
  expect(vendor.categories).toEqual(['vendor', 'community']);
}
