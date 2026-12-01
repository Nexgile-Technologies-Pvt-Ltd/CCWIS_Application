import type request from 'supertest';
import { expect } from 'vitest';
import type { RfsSteps } from './rfs-steps-base.js';

/**
 * Increment 132 (F4 phase 1) and 142 (phase 2): every PUT requires If-Match. Without the header the
 * edit is refused with 422 (REQUIRED on If-Match); with a stale version it is refused with 409
 * VERSION_CONFLICT; with the current version it saves.
 */
export async function staleThenCurrent(
  api: () => ReturnType<typeof request>,
  auth: { Authorization: string },
  url: string,
  body: object,
  version: number,
): Promise<void> {
  expect(typeof version, `${url}: the view exposes the version`).toBe('number');
  const missing = await api().put(url).set(auth).send(body);
  expect(missing.status, JSON.stringify(missing.body)).toBe(422);
  expect(missing.body.details).toEqual(
    expect.arrayContaining([expect.objectContaining({ field: 'If-Match', code: 'REQUIRED' })]),
  );
  const stale = await api()
    .put(url)
    .set(auth)
    .set('If-Match', String(version + 7))
    .send(body);
  expect(stale.status, JSON.stringify(stale.body)).toBe(409);
  expect(stale.body.code).toBe('VERSION_CONFLICT');
  const current = await api().put(url).set(auth).set('If-Match', String(version)).send(body);
  expect(current.status, JSON.stringify(current.body)).toBe(200);
}

/**
 * The service case's own PUTs, on an open case with a draft plan version: the plan header, a plan
 * item, a child's candidacy, the county and a visitation plan.
 */
export async function ifMatchServiceCase({ s, caseUrl, api, as, caseView }: RfsSteps): Promise<void> {
  const cw = await as('caseworker');
  let view = await caseView('caseworker');
  const planUrl = `/api/v1/casework/plans/${view.plan.id}`;
  await staleThenCurrent(
    api,
    cw,
    `${planUrl}/header`,
    { name: 'SYN Family Service Plan v2' },
    view.plan.version,
  );
  const item = view.plan.items[0];
  await staleThenCurrent(api, cw, `${planUrl}/items/${item.id}`, { comments: 'SYN: reviewed' }, item.version);
  const c = view.plan.candidacies[0];
  const { track, candidate, determinedOn, criteria, ebpReferral, ebpUtilization, ebpReason } = c;
  const candidacy = { track, candidate, determinedOn, criteria, ebpReferral, ebpUtilization, ebpReason };
  await staleThenCurrent(
    api,
    cw,
    `${planUrl}/candidacy/${s['child']}`,
    { ...candidacy, familyFirstAttested: c.familyFirstAttested },
    c.version,
  );
  view = await caseView('supervisor');
  await staleThenCurrent(
    api,
    await as('supervisor'),
    `${caseUrl}/county`,
    { county: 'SYN County' },
    view.version,
  );
  const v = view.visitationPlans[0];
  const visit = {
    childPersonId: v.childPersonId,
    visitor: v.visitor,
    frequency: v.frequency,
    establishedOn: v.establishedOn,
  };
  await staleThenCurrent(api, cw, `${caseUrl}/visitation-plans/${v.id}`, visit, v.version);
}

/** The closure record names the case version (run once the record is saved). */
export async function ifMatchClosure({ caseUrl, api, as, caseView }: RfsSteps): Promise<void> {
  const answers = {
    reason: 'goals-met',
    goalsMet: true,
    summary: 'SYN: evenings are calmer; school place restored.',
  };
  const { version } = await caseView('caseworker');
  await staleThenCurrent(api, await as('caseworker'), `${caseUrl}/closure`, { answers }, version);
}
