import type request from 'supertest';
import { expect } from 'vitest';
import { vendorCategoryChecks } from './finance-history-flow.js';

type Api = () => ReturnType<typeof request>;
type As = (user: string) => Promise<{ Authorization: string }>;

/**
 * Increment 186 (S1 Fin013 r97-103; FD 14 images 8 and 15): accounts payable for a paid purchase
 * payment. The Payment ID, type, cost not to exceed and actual cost, payment date; the search by
 * Vendor ID and Client ID; Update Check Status ("Interfaced" stays with the interface); the
 * documents of a payment follow the finance read rule; the vendor's 1099 defaults.
 * Synthetic data only.
 */
export async function purchasePayables(ctx: {
  api: Api;
  as: As;
  authorizationId: string;
  vendorId: string;
  today: string;
}): Promise<void> {
  const { api, as } = ctx;
  const search = async (query: string) =>
    (
      await api()
        .get(`/api/v1/finance/purchase-payments${query}`)
        .set(await as('finance'))
        .expect(200)
    ).body as {
      id: string;
      clientId: string | null;
      payments: Record<string, unknown>[];
      payee: Record<string, unknown> | null;
    }[];
  const vendors = (
    await api()
      .get('/api/v1/finance/vendors')
      .set(await as('finance'))
      .expect(200)
  ).body as { id: string; vendorNumber: string }[];
  const vendorNumber = vendors.find((v) => v.id === ctx.vendorId)!.vendorNumber;

  const [pa] = (await search(`?vendorId=${vendorNumber}`)).filter((p) => p.id === ctx.authorizationId);
  expect(pa, 'found by Vendor ID').toBeTruthy();
  expect(pa!.payee).toMatchObject({ vendorNumber, tinMasked: expect.stringMatching(/^•••-••-\d{4}$/) });
  expect(JSON.stringify(pa)).not.toMatch(/tinEncrypted|tinHash/);
  const [paid, returned] = pa!.payments as { id: string; paymentNumber: string }[];
  expect(paid).toMatchObject({
    paymentNumber: expect.stringMatching(/^PMT-\d{2}-\d+$/),
    paymentType: 'flex-fund',
    costNotToExceedCents: 250_000,
    actualCostCents: 120_000,
    status: 'paid',
    paidOn: ctx.today,
    checkStatus: null,
  });
  expect(returned!.paymentNumber).toMatch(/^PMT-/);
  expect(await search('?vendorId=SYN-NOPE')).toEqual([]);
  expect(pa!.clientId).toMatch(/^P-/);
  expect((await search(`?clientId=${pa!.clientId}`)).map((p) => p.id)).toContain(ctx.authorizationId);
  expect(await search('?clientId=SYN-NOBODY')).toEqual([]);

  // S1 r102-103: Update Check Status. Interfaced is the accounting interface's; others are refused.
  const check = async (number: string, checkStatus: string, status: number, user = 'finance') =>
    api()
      .post(`/api/v1/finance/payments/${number}/check-status`)
      .set(await as(user))
      .send({ checkStatus })
      .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(status));
  await check(paid!.paymentNumber, 'interfaced', 422);
  await check(paid!.paymentNumber, 'lost', 422);
  await check(paid!.paymentNumber, 'remailed', 403, 'caseworker');
  await check(returned!.paymentNumber, 'returned', 422);
  await check('PMT-26-99999', 'returned', 404);
  await check(paid!.paymentNumber, 'remailed', 201);
  const [after] = (await search(`?vendorId=${vendorNumber}`)).filter((p) => p.id === ctx.authorizationId);
  expect(after!.payments[0]).toMatchObject({ checkStatus: 'remailed' });

  // FD 14 image 8 documents grid (FIN-PA-14): the finance reader may list them; a case worker may not.
  const docs = (user: string) =>
    as(user).then((h) =>
      api().get(`/api/v1/documents?subjectType=finance.pa-payment&subjectId=${paid!.id}`).set(h),
    );
  expect((await docs('finance')).status).toBe(200);
  expect((await docs('caseworker')).status).toBe(403);

  // FIN-VEN-9: the vendor's 1099 defaults (a reportable payee names its type).
  const set1099 = async (body: Record<string, unknown>, status: number) =>
    api()
      .post(`/api/v1/finance/vendors/${ctx.vendorId}/form-1099`)
      .set(await as('finance'))
      .send(body)
      .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(status));
  await set1099({ reportable1099: true }, 422);
  await set1099({ reportable1099: true, type1099: 'misc' }, 201);
  const vendor = (
    await api()
      .get('/api/v1/finance/vendors')
      .set(await as('finance'))
      .expect(200)
  ).body.find((v: { id: string }) => v.id === ctx.vendorId);
  expect(vendor).toMatchObject({ reportable1099: true, type1099: 'misc' });
  // A payment that does not say takes the vendor's defaults.
  await api()
    .post(`/api/v1/finance/purchase-authorizations/${ctx.authorizationId}/payments`)
    .set(await as('finance'))
    .send({
      invoiceNumber: 'SYN-INV-186',
      invoiceOn: ctx.today,
      serviceOn: ctx.today,
      amountCents: 500,
      vendorId: ctx.vendorId,
      paymentMethod: 'check',
    })
    .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(201))
    .expect((r) => expect(r.body).toMatchObject({ reportable1099: true, type1099: 'misc' }));
  await set1099({ reportable1099: false }, 201);
  // Increment 187 (FIN-VEN-7): provider categories; a non-paid community vendor is not paid.
  await vendorCategoryChecks({
    api,
    as,
    vendorId: ctx.vendorId,
    authorizationId: ctx.authorizationId,
    today: ctx.today,
  });
}

/**
 * Increment 186 (FIN-PA-1; MAP Case Module r51-52): a purchase for a vendor service logged on the
 * case (Service ID); an id that is not one of the case's entries is refused. The request is withdrawn
 * afterwards so the later steps see the same purchases.
 */
export async function serviceLogPurchase(ctx: {
  api: Api;
  as: As;
  caseId: string;
  vendorId: string;
  /** Any id that is not a service log entry of the case. */
  otherId: string;
}): Promise<void> {
  const { api, as } = ctx;
  const forLog = async (serviceLogId: string, status: number) =>
    api()
      .post(`/api/v1/finance/cases/${ctx.caseId}/purchase-authorizations`)
      .set(await as('caseworker'))
      .send({
        serviceLogId,
        vendorId: ctx.vendorId,
        service: 'SYN: tutoring',
        amountCents: 2_000,
        // Increment 238 (B13): Fiscal Category Code*, Start Date* and End Date*.
        fiscalCategory: 'other',
        startOn: '2026-11-02',
        endOn: '2026-11-30',
      })
      .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(status));
  await forLog(ctx.otherId, 422);
  await api()
    .post(`/api/v1/casework/cases/${ctx.caseId}/service-logs`)
    .set(await as('caseworker'))
    .send({
      service: 'SYN: tutoring',
      plannedStart: '2026-11-02',
      personIds: [],
      frequency: 'Weekly',
      duration: '1 hour',
      estimatedStart: '2026-11-02T15:00:00Z',
      estimatedEnd: '2026-11-28T15:00:00Z',
    })
    .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(201));
  const view = (
    await api()
      .get(`/api/v1/finance/cases/${ctx.caseId}/purchase-authorizations`)
      .set(await as('caseworker'))
      .expect(200)
  ).body;
  const [log] = view.serviceLogs;
  expect(log).toMatchObject({ service: 'SYN: tutoring', plannedStart: '2026-11-02' });
  const made = (await forLog(log.id, 201)).body;
  expect(made).toMatchObject({ serviceLogId: log.id, authorizationNumber: expect.stringMatching(/^PA-/) });
  await api()
    .post(`/api/v1/finance/purchase-authorizations/${made.id}/transitions/cancel`)
    .set(await as('caseworker'))
    .expect(201);
}
