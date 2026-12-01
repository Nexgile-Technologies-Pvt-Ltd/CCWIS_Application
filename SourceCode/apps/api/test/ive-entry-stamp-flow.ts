import type request from 'supertest';
import { expect } from 'vitest';

type Api = () => ReturnType<typeof request>;
type As = (user: string) => Promise<Record<string, string>>;
type View = (who?: string) => Promise<Record<string, unknown>>;
type Row = Record<string, unknown>;
type Saved = { members: { incomes: Row[]; assets?: Row[] }[] };

/**
 * Increment 183 (FD 11 img4, img5; rows IVE-FC-46, IVE-FC-47): the server stamps each income and
 * asset with the entry date and the signed-in user (a stamp the client makes is replaced), an income
 * gets its data source, and an asset keeps its account, beneficiary and address. Leaves a household
 * saved (the caller saves its own household and determines again).
 */
export async function iveEntryStampChecks({
  api,
  as,
  id,
  view,
}: {
  api: Api;
  as: As;
  id: string;
  view: View;
}) {
  const path = `/api/v1/eligibility/determinations/${id}/household`;
  const put = async (body: Row, status: number) => {
    const v = await view();
    return api()
      .put(path)
      .set(await as('ivespec'))
      .set('If-Match', String(v['version']))
      .send(body)
      .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(status));
  };
  const income = {
    source: 'employment',
    earned: true,
    frequency: 'monthly',
    amountCents: 40_000,
    verification: 'pay-stub',
    enteredOn: '2000-01-01',
    enteredBy: 'SYN Forged',
  };
  const asset = {
    type: 'cash',
    verification: 'cares-verified',
    marketValueCents: 10_000,
    accountNumber: 'SYN-ACCT-1',
    beneficiary: 'SYN Beneficiary',
    address1: '1 SYN Bank Street',
    address2: 'Suite 2',
    city: 'Synville',
    state: 'MN',
    county: 'Demo County',
    zip: '55001',
  };
  const member = (incomes: Row[], assets: Row[]) => ({
    key: 'mother',
    label: 'SYN mother',
    role: 'parent',
    inUnit: true,
    incomes,
    assets,
  });
  const household = (incomes: Row[], assets: Row[]) => ({
    month: '2026-08',
    members: [member(incomes, assets)],
  });

  await put(household([income], [{ ...asset, state: 'ZZ' }]), 422);
  await put(household([{ ...income, dataSource: 'not-a-source' }], [asset]), 422);
  await put(household([income], [asset]), 200);
  let saved = (await view())['household'] as Saved;
  const stampedIncome = saved.members[0]!.incomes[0]!;
  expect(stampedIncome).toMatchObject({ dataSource: 'ccwis' });
  expect(stampedIncome['enteredOn']).not.toBe('2000-01-01');
  expect(stampedIncome['enteredOn']).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(stampedIncome['enteredBy']).toEqual(expect.any(String));
  expect(stampedIncome['enteredBy']).not.toBe('SYN Forged');
  const stampedAsset = saved.members[0]!.assets![0]!;
  expect(stampedAsset).toMatchObject({ ...asset, enteredOn: stampedIncome['enteredOn'] });

  // A stamp the server made is kept on the next save.
  await put(household([{ ...stampedIncome, dataSource: 'person-finance' }], [stampedAsset]), 200);
  saved = (await view())['household'] as Saved;
  expect(saved.members[0]!.incomes[0]).toMatchObject({
    enteredOn: stampedIncome['enteredOn'],
    enteredBy: stampedIncome['enteredBy'],
    dataSource: 'person-finance',
  });

  // The household filled from the case marks Finance › Income rows as such.
  const prefill = await api()
    .get(`${path}/prefill`)
    .set(await as('ivespec'))
    .expect(200);
  for (const m of prefill.body.members as { incomes: Row[] }[])
    for (const i of m.incomes) expect(i['dataSource']).toBe('person-finance');
}
