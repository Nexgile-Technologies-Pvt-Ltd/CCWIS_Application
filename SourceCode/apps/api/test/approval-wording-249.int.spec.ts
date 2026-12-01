import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { purchaseServiceCase } from './purchase-case-flow.js';
import { activeVendor } from './vendor-flow.js';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 249 (spec part B, B13; Q-A4): the approval inbox's words come from
 * `work.approval-decisions` with every item, the purchase authorization's toast is its new status
 * ("Forwarded to funding approval"), a return still needs a comment, and the history keeps the
 * wording. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
interface Item {
  id: string;
  version: number;
  kind: string;
  event: string;
  reference: string | null;
  wording: Record<string, string> | null;
}

describe.skipIf(!url)('Approval inbox wording (increment 249)', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const id = (u: string) => t.users[u]!.id;
  const send = async (service: string) =>
    (
      await api()
        .post(`/api/v1/finance/cases/${s['case']}/purchase-authorizations`)
        .set(await as('caseworker'))
        .send({
          vendorId: s['vendor'],
          service,
          amountCents: 40_000,
          startOn: '2026-11-02',
          endOn: '2026-11-30',
          fiscalCategory: 'child-care',
          justification: 'SYN: the parent starts a job training course',
        })
        .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(201))
    ).body as { id: string; authorizationNumber: string };
  const inbox = async (path = '') =>
    (
      await api()
        .get(`/api/v1/work/approvals${path}`)
        .set(await as('supervisor'))
        .expect(200)
    ).body as Item[];
  const decide = (item: Item, body: Record<string, unknown>) =>
    api().post(`/api/v1/work/approvals/${item.id}/decide`).set('If-Match', String(item.version)).send(body);

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        fiscalsup: ROLE_GRANTS['fiscalsup']!,
        finworker: ROLE_GRANTS['finworker']!,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        fiscal: ['fiscalsup'],
        finance: ['finworker'],
      },
      { productDefaults: true },
    )) as T;
    s['case'] = (await purchaseServiceCase(api, as, id('caseworker'))).caseId;
    s['vendor'] = await activeVendor(api, as, 'SYN Wording Day Care', '000000249');
  });

  afterAll(async () => {
    await t?.close();
  });

  it('every item carries the wording of its kind', async () => {
    const pa = await send('SYN: day care fees, wording');
    const item = (await inbox()).find((a) => a.reference === pa.authorizationNumber)!;
    expect(item).toMatchObject({
      kind: 'finance.purchase-authorization',
      event: 'Purchase authorization',
      wording: { returnLabel: 'Return', returnedWord: 'Returned', approvedMessage: '', returnedMessage: '' },
    });
    s['pa1'] = pa.authorizationNumber;
  });

  it('approving returns the new status as the toast: Forwarded to funding approval', async () => {
    const item = (await inbox()).find((a) => a.reference === s['pa1'])!;
    const res = await decide(item, { decision: 'approve', note: 'SYN: within the budget' })
      .set(await as('supervisor'))
      .expect(201);
    expect(res.body).toMatchObject({ status: 'approved', toast: 'Forwarded to funding approval' });
  });

  it('a return needs a comment, gives no toast of its own, and the history keeps the wording', async () => {
    const pa = await send('SYN: day care fees, returned');
    const item = (await inbox()).find((a) => a.reference === pa.authorizationNumber)!;
    await decide(item, { decision: 'return' })
      .set(await as('supervisor'))
      .expect(422);
    const res = await decide(item, { decision: 'return', note: 'SYN: attach the quote' })
      .set(await as('supervisor'))
      .expect(201);
    expect(res.body).toEqual({ id: item.id, status: 'returned' });
    const history = await inbox('/history');
    expect(history.find((a) => a.id === item.id)).toMatchObject({
      status: 'returned',
      wording: { returnedWord: 'Returned' },
    });
  });
});
