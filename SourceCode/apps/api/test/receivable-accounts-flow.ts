import type request from 'supertest';
import { expect } from 'vitest';
import { fiscalSupervisor } from './receivables-flow.js';
import { providerAccountChecks } from './finance-history-flow.js';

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
  readonly dateAgo: (days: number) => string;
}

/**
 * Increment 169 (S1 Fin016–Fin022, FD 14 images 2, 5, 9, 14, 16), after `writeOffAndReverse`: a
 * $2,000 receivable tied to the provider's paid clothing allowance; the provider search and the
 * provider's account (overpayments with client, date identified, aging, A/R, collection and
 * write-off status; balances by type; the write-off history); the collection status; the
 * collection notices; a payment plan replaced by another; and the fiscal audit trail.
 */
export async function receivableAccounts({ api, as, decide, dateAgo }: Flow) {
  const get = async (path: string) =>
    (
      await api()
        .get(`/api/v1/finance/receivables/${path}`)
        .set(await as('finance'))
        .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(200))
    ).body;
  const post = async (path: string, body: Record<string, unknown>, status = 201) =>
    (
      await api()
        .post(`/api/v1/finance/receivables/${path}`)
        .set(await as('finance'))
        .send(body)
        .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(status))
    ).body;
  const today = dateAgo(0);
  const [cedar] = await get('providers?search=cedar');
  expect(cedar).toMatchObject({ name: 'SYN Foster Home Cedar', totalBalanceCents: 0 });
  const provider = cedar.providerRefId as string;
  const [original] = (await get(`providers/${provider}/original-payments`)).filter(
    (o: { type: string }) => o.type === 'ancillary-payment',
  );
  const approverId = await fiscalSupervisor(api, as);
  const created = await post('', {
    providerRefId: provider,
    reason: 'overpayment',
    note: 'SYN: the clothing was returned to the store',
    amountCents: 200_000,
    collectionStatus: 'notice-1-sent',
    originalPaymentType: 'ancillary-payment',
    originalPaymentId: original.id,
    identifiedOn: dateAgo(3),
    approverId,
  });
  expect((await get('providers?search=cedar'))[0]).toMatchObject({ pendingApprovalCents: 200_000 });
  await decide('fiscal', 'finance.receivable', 'approve');

  const account = async () => get(`providers/${provider}`);
  const row = async () => (await account()).overpayments.find((o: { id: string }) => o.id === created.id);
  let view = await account();
  expect(view.summary).toMatchObject({ totalBalanceCents: 200_000, pendingApprovalCents: 0 });
  expect(view.summary.byType).toEqual([{ type: 'ancillary-payment', balanceCents: 200_000 }]);
  expect(await row()).toMatchObject({
    approvalStatus: 'Approved',
    identifiedOn: dateAgo(3),
    agingDays: 3,
    arStatus: 'outstanding',
    collectionStatus: 'notice-1-sent',
    serviceFrom: original.serviceFrom,
    clientName: original.clientName,
    receivableNumber: expect.stringMatching(/^AR-/),
    // FIN-AR-15 (S1 r161): the collection history row of the overpayment.
    originalPaymentRef: (original.id as string).slice(0, 8).toUpperCase(),
    clientNumber: original.clientNumber,
    overpaymentCents: 200_000,
    collectedCents: 0,
    balanceCents: 200_000,
    writeOffStatus: null,
  });
  // Newest first: the overpayments, and each one's receipts and offsets.
  expect(view.overpayments[0].id).toBe(created.id);
  const at = (rows: { createdAt: string }[]) => rows.map((r) => Date.parse(r.createdAt));
  const times = at(view.collections);
  expect(times).toEqual([...times].sort((a, b) => b - a));
  // Every earlier write-off is listed with who asked and who approved (FD 14 image 16).
  expect(view.writeOffs.length).toBeGreaterThan(1);
  expect(view.writeOffs.every((w: { submittedBy: string }) => w.submittedBy)).toBe(true);

  // A write-off waiting for approval shows as Write-Off Request; denied, Outstanding again.
  await post(`${created.id}/write-offs`, {
    reason: 'uncollectible',
    note: 'SYN provider cannot repay',
    amountCents: 150_000,
    approverId,
  });
  expect(await row()).toMatchObject({ arStatus: 'write-off-request', writeOffStatus: 'Pending' });
  await decide('fiscal', 'finance.receivable-write-off', 'return');
  expect(await row()).toMatchObject({ arStatus: 'outstanding', writeOffStatus: 'Denied' });

  // Collection status (code table) and its date; the notice that goes with it.
  await post(`${created.id}/collection-status`, { collectionStatus: 'lawsuit' }, 422);
  await post(`${created.id}/collection-status`, { collectionStatus: 'notice-2-sent' });
  expect(await row()).toMatchObject({ collectionStatus: 'notice-2-sent', collectionStatusOn: today });
  const notices = await get(`${created.id}/notices`);
  expect(notices.map((n: { template: string }) => n.template)).toEqual([
    'recovery-notice',
    'offset-notice',
    'debt-referral-notice',
    'ar-balance-notice',
    'overpayment-notice-1',
    'overpayment-notice-2',
    'overpayment-notice-3',
  ]);
  const second = notices.find((n: { forCollectionStatus: boolean }) => n.forCollectionStatus);
  expect(second).toMatchObject({ template: 'overpayment-notice-2', title: 'Overpayment notice 2' });
  expect(second.body).toContain('Dear SYN Foster Home Cedar,');
  expect(second.body).toContain('$2,000.00');
  await post(`${created.id}/notices`, { template: 'not-a-notice' }, 422);
  await post(`${created.id}/notices`, { template: 'overpayment-notice-2' });

  // Payment plan (FD 14 image 9): one value set, the rest calculated; a new plan replaces it.
  await post(
    `${created.id}/payment-plan`,
    { option: 'monthly-amount', value: 50_000, startOn: dateAgo(40) },
    422,
  );
  expect(
    await post(`${created.id}/payment-plan`, { option: 'monthly-amount', value: 50_000, startOn: today }),
  ).toMatchObject({ months: 4, percent: 25, status: 'active' });
  await post(`${created.id}/payment-plan`, {
    option: 'percentage',
    value: 50,
    startOn: today,
    reasons: 'SYN: the provider asked to pay faster',
  });
  view = await account();
  expect(view.paymentPlans.map((p: { status: string; months: number }) => [p.status, p.months])).toEqual([
    ['active', 2],
    ['replaced', 4],
  ]);

  // FISCAL AUDIT TRAIL: the captured changes, newest first, with who made them.
  const trail = await get(`${created.id}/audit-trail`);
  expect(trail.length).toBeGreaterThan(3);
  expect(trail.every((e: { by: string }) => e.by)).toBe(true);
  expect(
    trail.some((e: { changes: { field: string; to: string }[] }) =>
      e.changes.some((c) => c.field === 'Collection status' && c.to === 'notice-2-sent'),
    ),
  ).toBe(true);

  // Increment 185 (FIN-AR-15 follow-up): paid in full, the row still shows its A/R status.
  await post(`${created.id}/receipts`, {
    amountCents: 200_000,
    receivedOn: today,
    method: 'check',
    reference: 'SYN-CHK-185',
    paymentType: 'ancillary-payment',
  });
  expect(await row()).toMatchObject({
    status: 'collected',
    balanceCents: 0,
    collectedCents: 200_000,
    arStatus: 'collected',
    agingDays: null,
  });
  view = await account();
  const closed = view.overpayments.filter((o: { status: string }) =>
    ['collected', 'written-off'].includes(o.status),
  );
  expect(closed.length).toBeGreaterThan(1);
  expect(closed.every((o: { status: string; arStatus: string }) => o.arStatus === o.status)).toBe(true);
  // Increment 187: provider information, tax id on the search, Reason and Notes, documents.
  await providerAccountChecks({ api, as, providerRefId: provider, approverId });
}
