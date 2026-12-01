import type request from 'supertest';
import { expect } from 'vitest';

type Api = () => ReturnType<typeof request>;
type As = (user: string) => Promise<{ Authorization: string }>;
interface Flow {
  readonly api: Api;
  readonly as: As;
  readonly decide: (
    user: string,
    kind: string,
    decision: 'approve' | 'return',
    status?: number,
  ) => Promise<unknown>;
  readonly requestExpense: (body: Record<string, unknown>, status?: number) => Promise<unknown>;
  readonly dateAgo: (days: number) => string;
}

/** Increment 168: the one finance supervisor a finance request can be sent to in these tenants. */
export async function fiscalSupervisor(api: Api, as: As): Promise<string> {
  const { approvers } = (
    await api()
      .get('/api/v1/finance/approvers')
      .set(await as('finance'))
      .expect(200)
  ).body as { approvers: { id: string }[] };
  expect(approvers).toHaveLength(1);
  return approvers[0]!.id;
}

/**
 * Increment 60 (Q48-1): the receivable the previous ancillary run raised is collected by a receipt
 * and by an offset from the next run, with a manual receivable for the same provider, oldest first.
 */
export async function collectReceivables({ api, as, decide, requestExpense, dateAgo }: Flow) {
  const list = async () =>
    (
      await api()
        .get('/api/v1/finance/receivables')
        .set(await as('finance'))
        .expect(200)
    ).body;
  const first = await list();
  let { receivables } = first;
  const { payees } = first;
  const [raised] = receivables;
  expect(raised).toMatchObject({
    source: 'run-shortfall',
    status: 'open',
    balanceCents: 5_000,
    receivableNumber: expect.stringMatching(/^AR-\d{2}-\d{5}$/),
    providerName: 'SYN Foster Home Cedar',
  });
  const receipt = async (body: Record<string, unknown>, status = 201) =>
    api()
      .post(`/api/v1/finance/receivables/${raised.id}/receipts`)
      .set(await as('finance'))
      .send({
        amountCents: 1_000,
        receivedOn: dateAgo(1),
        method: 'check',
        reference: 'SYN-CHK-1',
        paymentType: 'ancillary-payment',
        ...body,
      })
      .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(status));
  await receipt({ amountCents: 6_000 }, 422);
  await receipt({ receivedOn: '2999-01-01' }, 422);
  // Increment 169 (S1 r165): Payment Type* from its list; the state collections unit is a method.
  await receipt({ paymentType: undefined }, 422);
  await receipt({ paymentType: 'lottery' }, 422);
  await receipt({ note: 'SYN check from the provider' });

  // A manual receivable for the same provider, approved by the fiscal supervisor the worker picks
  // (increment 168, S1 r133-134).
  const provider = payees.find((x: { name: string }) => x.name === 'SYN Foster Home Cedar').id;
  // Increment 169 (S1 r129-130): the original payment, chosen from the provider's paid payments.
  const originals = (
    await api()
      .get(`/api/v1/finance/receivables/providers/${provider}/original-payments`)
      .set(await as('finance'))
      .expect(200)
  ).body as { type: string; id: string; amountCents: number; clientName: string }[];
  const original = originals.find((o) => o.type === 'ancillary-payment')!;
  expect(original).toMatchObject({ amountCents: 15_000, clientName: expect.any(String) });
  const manual = {
    providerRefId: provider,
    reason: 'duplicate',
    note: 'SYN: September paid twice',
    amountCents: 3_000,
    collectionStatus: 'ar-balance-notice',
    originalPaymentType: original.type,
    originalPaymentId: original.id,
  };
  await api()
    .post('/api/v1/finance/receivables')
    .set(await as('finance'))
    .send({ ...manual, collectionStatus: undefined })
    .expect(422);
  await api()
    .post('/api/v1/finance/receivables')
    .set(await as('finance'))
    .send({ ...manual, originalPaymentId: raised.id })
    .expect(422);
  await api()
    .post('/api/v1/finance/receivables')
    .set(await as('finance'))
    .send(manual)
    .expect(422);
  const approverId = await fiscalSupervisor(api, as);
  await api()
    .post('/api/v1/finance/receivables')
    .set(await as('finance'))
    .send({ ...manual, approverId })
    .expect(201);
  await decide('finance', 'finance.receivable', 'approve', 403);
  await decide('fiscal', 'finance.receivable', 'approve');

  // The next ancillary payment to the provider ($150) is offset by both, oldest first.
  await requestExpense({});
  for (const user of ['supervisor', 'finance', 'fiscal'])
    await decide(user, 'finance.ancillary-payment', 'approve');
  const run = (
    await api()
      .post('/api/v1/finance/runs')
      .set(await as('finance'))
      .send({ month: dateAgo(0).slice(0, 7), type: 'ancillary' })
      .expect(201)
  ).body;
  expect(run).toMatchObject({ totalCents: 15_000 - 4_000 - 3_000, offsetCents: 7_000, receivableCents: 0 });
  await api()
    .post(`/api/v1/finance/runs/${run.id}/transitions/submit`)
    .set(await as('finance'))
    .expect(201);
  await decide('fiscal', 'finance.payment-run', 'approve');
  // Increment 186 (FD 14 image 6 Offset Amount): the offset is kept on the payment it was taken from.
  const offsetLine = (
    await api()
      .get('/api/v1/finance/ancillary-payments/paid')
      .set(await as('finance'))
      .expect(200)
  ).body.items.find((p: { offsetCents: number }) => p.offsetCents > 0);
  expect(offsetLine).toMatchObject({
    amountCents: 15_000,
    offsetCents: 7_000,
    paymentNumber: expect.stringMatching(/^PMT-/),
    paidOn: dateAgo(0),
  });
  ({ receivables } = await list());
  expect(
    receivables.map((r: { status: string; balanceCents: number; collections: { kind: string }[] }) => [
      r.status,
      r.balanceCents,
      r.collections.map((c) => c.kind),
    ]),
  ).toEqual([
    ['collected', 0, ['offset']],
    ['collected', 0, ['receipt', 'offset']],
  ]);
}
