import type request from 'supertest';
import { expect } from 'vitest';
import { fiscalSupervisor } from './receivables-flow.js';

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
}
interface Collection {
  id: string;
  kind: string;
  status: string;
  amountCents: number;
}
interface Receivable {
  id: string;
  source: string;
  status: string;
  balanceCents: number;
  collections: Collection[];
}

/**
 * Increment 73 (Q60-1), after `collectReceivables`: the run-raised receivable's check is returned, so
 * its receipt is reversed and the receivable reopens; the finance worker writes the $10 off at once
 * (under the $1,000 approval amount). A $1,500 manual receivable written off waits for the fiscal
 * supervisor, who approves it; the finance worker cannot.
 */
export async function writeOffAndReverse({ api, as, decide }: Flow) {
  const list = async () =>
    (
      await api()
        .get('/api/v1/finance/receivables')
        .set(await as('finance'))
        .expect(200)
    ).body as { payees: { id: string; name: string }[]; receivables: Receivable[] };
  const post = async (path: string, body: Record<string, unknown>, status = 201) =>
    (
      await api()
        .post(`/api/v1/finance/receivables/${path}`)
        .set(await as('finance'))
        .send(body)
        .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(status))
    ).body;
  const raisedOf = async () => (await list()).receivables.find((r) => r.source === 'run-shortfall')!;

  const raised = await raisedOf();
  const receipt = raised.collections.find((c) => c.kind === 'receipt')!;
  const approverId = await fiscalSupervisor(api, as);
  // Increment 168 (S1 Fin021/Fin022, FD 14 image 3): a coded reason, a partial or full amount, and
  // the finance supervisor's approval before the balance goes back up.
  const reverse = (body: Record<string, unknown>, status = 201) =>
    post(
      `${raised.id}/receipts/${receipt.id}/reverse`,
      { reason: 'nsf-notice', note: 'SYN check returned unpaid by the bank', approverId, ...body },
      status,
    );
  await reverse({ amountCents: 400, reason: 'returned-check' }, 422);
  await reverse({ amountCents: 1_001 }, 422);
  await reverse({ amountCents: 400, approverId: undefined }, 422);
  expect(await reverse({ amountCents: 400 })).toMatchObject({ status: 'requested' });
  await reverse({ amountCents: 400 }, 422);
  // Nothing changes until the supervisor approves; the worker who asked cannot.
  expect(await raisedOf()).toMatchObject({ status: 'collected', balanceCents: 0 });
  await decide('finance', 'finance.receipt-reversal', 'approve', 403);
  await decide('fiscal', 'finance.receipt-reversal', 'approve');
  expect(await raisedOf()).toMatchObject({ status: 'open', balanceCents: 400 });
  // The rest of the receipt: a denial leaves the balance, then the approval reverses the receipt.
  await reverse({ amountCents: 601 }, 422);
  await reverse({ amountCents: 600, reason: 'data-entry-error', note: undefined });
  await decide('fiscal', 'finance.receipt-reversal', 'return');
  expect(await raisedOf()).toMatchObject({ status: 'open', balanceCents: 400 });
  await reverse({ amountCents: 600 });
  await decide('fiscal', 'finance.receipt-reversal', 'approve');
  expect(await raisedOf()).toMatchObject({ status: 'open', balanceCents: 1_000 });

  const writeOff = { reason: 'cost-to-collect', note: 'SYN costs more to collect than is owed' };
  await post(`${raised.id}/write-offs`, { ...writeOff, amountCents: 2_000 }, 422);
  await post(`${raised.id}/write-offs`, { ...writeOff, reason: 'not-a-reason', amountCents: 1_000 }, 422);
  expect(await post(`${raised.id}/write-offs`, { ...writeOff, amountCents: 1_000 })).toMatchObject({
    status: 'posted',
    needsApproval: false,
  });
  const done = await raisedOf();
  expect(done).toMatchObject({ status: 'written-off', balanceCents: 0 });
  expect(done.collections.map((c) => [c.kind, c.status])).toEqual([
    ['receipt', 'reversed'],
    ['offset', 'posted'],
    ['reversal', 'posted'],
    ['reversal', 'returned'],
    ['reversal', 'posted'],
    ['write-off', 'posted'],
  ]);

  // Above the approval amount the fiscal supervisor approves.
  const { payees } = await list();
  const provider = payees.find((p) => p.name === 'SYN Foster Home Cedar')!.id;
  const big = await post('', {
    providerRefId: provider,
    reason: 'overpayment',
    note: 'SYN: paid for a month the home was closed',
    amountCents: 150_000,
    approverId,
    collectionStatus: 'recovery',
  });
  await decide('fiscal', 'finance.receivable', 'approve');
  const bigOff = { reason: 'uncollectible', note: 'SYN provider closed; no assets', amountCents: 150_000 };
  await post(`${big.id}/write-offs`, bigOff, 422);
  expect(await post(`${big.id}/write-offs`, { ...bigOff, approverId })).toMatchObject({
    status: 'requested',
    needsApproval: true,
  });
  await post(
    `${big.id}/write-offs`,
    { reason: 'uncollectible', note: 'SYN provider closed; no assets', amountCents: 1 },
    422,
  );
  await decide('finance', 'finance.receivable-write-off', 'approve', 403);
  await decide('fiscal', 'finance.receivable-write-off', 'approve');
  const closed = (await list()).receivables.find((r) => r.id === big.id)!;
  expect(closed).toMatchObject({ status: 'written-off', balanceCents: 0 });
}
