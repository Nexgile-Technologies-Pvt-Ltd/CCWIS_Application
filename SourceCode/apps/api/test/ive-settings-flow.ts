import { IVE_SETTINGS } from '@ccwis/model';
import type request from 'supertest';
import { expect } from 'vitest';
import { overrideRule } from './config-override.js';

type Api = () => ReturnType<typeof request>;
type As = (user: string) => Promise<Record<string, string>>;

/**
 * Increment 78, on an incomplete determination: Q13-3 (an agency that does not approve incomplete
 * determinations refuses to send one), and the facts the specialist records (Q13-2 agreement date,
 * Q15-2 extended care condition), whose change clears the determination.
 */
export async function iveSettingsChecks({
  api,
  as,
  id,
  view,
}: {
  api: Api;
  as: As;
  id: string;
  view: () => Promise<Record<string, unknown>>;
}) {
  const s = { ive: id };
  // Q13-3 (increment 78): an agency that does not approve incomplete determinations.
  await overrideRule(api, as, ['adminOne', 'adminTwo'], {
    key: IVE_SETTINGS.key,
    payload: {
      ...IVE_SETTINGS,
      rules: IVE_SETTINGS.rules.map((r) =>
        r.id === 'approve-incomplete' ? { ...r, then: { value: 'no' } } : r,
      ),
    },
  });
  await api()
    .post(`/api/v1/eligibility/determinations/${s.ive}/transitions/submit`)
    .set(await as('ivespec'))
    .send({ narrative: 'SYN: sending an incomplete determination.' })
    .expect(422);
  // Increment 78 (Q13-2, Q15-2): facts the specialist records; a change clears the determination.
  const facts = async (body: object, status: number) => {
    const version = (await view())['version'] as number;
    return api()
      .put(`/api/v1/eligibility/determinations/${s.ive}/facts`)
      .set(await as('ivespec'))
      .set('If-Match', String(version))
      .send(body)
      .expect(status);
  };
  await facts({ extensionCondition: 'not-a-condition' }, 422);
  await facts({ vpaSignedOn: '2026-01-01', extensionCondition: 'employment' }, 200);
  expect(await view()).toMatchObject({ outcome: null, extensionCondition: 'employment' });
  await facts({ vpaSignedOn: null, extensionCondition: null }, 200);
}

/**
 * Increment 132/142 (F4): If-Match is required on the worksheet and facts; a stale version is
 * refused with 409, the current one saves (and moves the version on). Ends with the worksheet saved.
 */
export async function iveIfMatchChecks({
  api,
  as,
  id,
  view,
  answers,
}: {
  api: Api;
  as: As;
  id: string;
  view: () => Promise<Record<string, unknown>>;
  answers: Record<string, unknown>;
}) {
  const version = (await view())['version'] as number;
  const put = async (path: string, v: number, body: object, status: number) =>
    api()
      .put(`/api/v1/eligibility/determinations/${id}/${path}`)
      .set({ ...(await as('ivespec')), 'If-Match': String(v) })
      .send(body)
      .expect(status);
  expect((await put('worksheet', version - 1, { answers }, 409)).body.code).toBe('VERSION_CONFLICT');
  await put('worksheet', version, { answers }, 200);
  await put('facts', version, { vpaSignedOn: null }, 409);
}
