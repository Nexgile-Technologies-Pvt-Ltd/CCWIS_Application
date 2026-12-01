import type request from 'supertest';
import { expect } from 'vitest';
import { clientHistoryChecks } from './finance-history-flow.js';

type Api = () => ReturnType<typeof request>;
type As = (user: string) => Promise<{ Authorization: string }>;

/**
 * Increment 186 (S1 Fin012 r88-94; FD 14 image 6): the Maintenance/Subsidy Payment search by payment
 * month, Provider ID and Client ID; the Payment ID per provider, the Payment Detail ID per child, the
 * gross, offset and net; the View Payment statement; Update Check Status. Synthetic data only.
 * `finance` is the finance worker, `reader` someone without finance access.
 */
export async function maintenancePayables(ctx: {
  api: Api;
  as: As;
  month: string;
  finance: string;
  reader: string;
}): Promise<{ id: string; amountCents: number }> {
  const { api, as } = ctx;
  const paid = async (query: string, status = 200) =>
    (
      await api()
        .get(`/api/v1/finance/maintenance-payments/paid?${query}`)
        .set(await as(ctx.finance))
        .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(status))
    ).body;
  // A search names at least one of the three.
  await paid('', 422);
  const [line] = await paid(`month=${ctx.month}`);
  expect(line).toMatchObject({
    fundingSource: 'title-iv-e',
    netCents: line.amountCents,
    adjustments: [],
    paymentNumber: expect.stringMatching(/^PMT-\d{2}-\d+$/),
    detailNumber: expect.stringMatching(/^PD-\d{2}-\d+$/),
    paymentType: 'maintenance',
    status: 'approved',
    offsetCents: 0,
    netPaidCents: line.amountCents,
    clientId: expect.stringMatching(/^P-/),
    providerId: expect.any(String),
    mailCode: null,
    checkStatus: null,
    paidOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
  });
  expect((await paid(`providerId=${line.providerId}`)).map((l: { id: string }) => l.id)).toContain(line.id);
  expect(await paid(`providerId=SYN-NO-PROVIDER&month=${ctx.month}`)).toEqual([]);
  expect((await paid(`clientId=${line.clientId}`)).map((l: { id: string }) => l.id)).toContain(line.id);
  expect(await paid(`clientId=SYN-NOBODY&month=${ctx.month}`)).toEqual([]);

  // S1 r91: the View Payment window lists every child paid under the Payment ID.
  const statement = (
    await api()
      .get(`/api/v1/finance/maintenance-payments/statements/${line.paymentNumber}`)
      .set(await as(ctx.finance))
      .expect(200)
  ).body;
  expect(statement).toMatchObject({
    paymentNumber: line.paymentNumber,
    providerId: line.providerId,
    grossCents: line.amountCents,
    offsetCents: 0,
    netPaidCents: line.amountCents,
    hiddenLines: 0,
    lines: [expect.objectContaining({ detailNumber: line.detailNumber, clientId: line.clientId })],
  });
  await api()
    .get('/api/v1/finance/maintenance-payments/statements/PMT-26-99999')
    .set(await as(ctx.finance))
    .expect(404);
  await api()
    .get(`/api/v1/finance/maintenance-payments/statements/${line.paymentNumber}`)
    .set(await as(ctx.reader))
    .expect(403);

  // S1 r93-94: Update Check Status; Interfaced belongs to the accounting interface.
  const check = async (checkStatus: string, status: number) =>
    api()
      .post(`/api/v1/finance/payments/${line.paymentNumber}/check-status`)
      .set(await as(ctx.finance))
      .send({ checkStatus })
      .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(status));
  await check('interfaced', 422);
  await check('cancelled', 201);
  const [after] = await paid(`clientId=${line.clientId}`);
  expect(after.checkStatus).toBe('cancelled');
  // Increment 187: the rates, the client and provider payment histories, the funding allocation.
  await clientHistoryChecks({ api, as, finance: ctx.finance, reader: ctx.reader, line });
  return line;
}
