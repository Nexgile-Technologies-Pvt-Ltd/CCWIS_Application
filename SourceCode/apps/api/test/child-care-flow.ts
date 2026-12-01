import type request from 'supertest';
import { expect } from 'vitest';

type Api = () => ReturnType<typeof request>;
type As = (user: string) => Promise<Record<string, string>>;

/**
 * Increment 160: a child-care ancillary payment. The family worker previews the amount (the child,
 * born 2019-03-03, is in the school-age band; SYN licensed family home rate $30.00 a full day); the
 * request carries the inputs, never a client amount that differs, and stores the calculation with
 * its trace for the approvers. The request is withdrawn at the end.
 */
export async function childCareChecks({
  api,
  as,
  placementId,
  requestExpense,
  view,
  dateAgo,
}: {
  api: Api;
  as: As;
  placementId: string;
  requestExpense: (body: Record<string, unknown>, status?: number) => Promise<unknown>;
  view: () => Promise<{ payments: Record<string, unknown>[] }>;
  dateAgo: (days: number) => string;
}) {
  const childCare = {
    providerType: 'licensed-family',
    unit: 'full-day',
    quantity: 10,
    region: 'syn-statewide',
  };
  const dates = { fromOn: dateAgo(20), toOn: dateAgo(10) };
  const preview = (who: string, body: Record<string, unknown>, status: number) =>
    as(who).then((h) =>
      api()
        .post(`/api/v1/finance/placements/${placementId}/child-care/calculate`)
        .set(h)
        .send(body)
        .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(status)),
    );
  const ok = await preview('caseworker', { ...childCare, ...dates }, 201);
  expect(ok.body.result).toMatchObject({
    band: 'school-age',
    fullDayCents: 3_000,
    unitRateCents: 3_000,
    amountCents: 30_000,
  });
  expect(ok.body.result.trace).toHaveLength(6);
  expect(ok.body.result.ruleRefs).toEqual(expect.arrayContaining(['finance.child-care-rate@v1']));
  await preview('supervisor', { ...childCare, ...dates }, 403);
  await preview('caseworker', { ...childCare, ...dates, quantity: 500 }, 422);
  await preview('caseworker', { ...childCare, ...dates, providerType: 'unknown-type' }, 422);
  await preview(
    'caseworker',
    { ...childCare, ...dates, region: 'syn-metro', unit: 'hour', quantity: 7 },
    201,
  );

  const base = { paymentType: 'child-care', ...dates, amountCents: undefined };
  await requestExpense({ ...base }, 422);
  await requestExpense({ paymentType: 'clothing', childCare }, 422);
  await requestExpense({ ...base, childCare, amountCents: 29_999 }, 422);
  await requestExpense({ ...base, childCare: { ...childCare, unit: 'month' } }, 422);
  await requestExpense({ ...base, childCare });
  const [p] = (await view()).payments;
  expect(p).toMatchObject({ paymentType: 'child-care', amountCents: 30_000, status: 'submitted' });
  expect((p!['calculation'] as { result: { trace: unknown[] } }).result.trace).toHaveLength(6);
  // The same amount sent by the client is accepted.
  await requestExpense({ ...base, childCare, amountCents: 30_000 });
  for (const pay of (await view()).payments.filter((x) => x['paymentType'] === 'child-care'))
    await api()
      .post(`/api/v1/finance/ancillary-payments/${String(pay['id'])}/transitions/cancel`)
      .set(await as('caseworker'))
      .expect(201);
}
