import {
  ADOPTION_DISCLOSURE_V3,
  ADOPTION_PLANNING_COMPLETE,
  ADOPTION_STOP_ORDER_V3,
  ROLE_GRANTS,
} from '@ccwis/model';
import request from 'supertest';
import { expect } from 'vitest';
import { ADMIN_GRANTS, overrideRule } from './config-override.js';
import { ago, approvedPlacement, approvedRemoval, decide, openCase } from './oohc-flow.js';
import { answerPlanQuestions } from './permanency-b10.js';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

type T = TestTenant & { users: Record<string, SyntheticUser> };
export const day = (iso: string) => iso.slice(0, 10);
export const dateAgo = (days: number) => day(ago(days));

/**
 * Increment 282: a tenant with a child in a foster home, an adoption and the agency settings that let
 * the adoption planning go on without the TPR recommendation and need only the disclosure checklist
 * (stop order v3 otherwise: the subsidy stop waits for the planning, break the link for the subsidy).
 */
export async function adoptionSubsidyTenant() {
  const t = (await startTenant(
    {
      intake: ROLE_GRANTS['intake']!,
      casesup: ROLE_GRANTS['casesup']!,
      caseworker: ROLE_GRANTS['caseworker']!,
      director: ROLE_GRANTS['director']!,
      admin: ADMIN_GRANTS,
    },
    {
      intakeWorker: ['intake'],
      supervisor: ['casesup'],
      caseworker: ['caseworker'],
      director: ['director'],
      adminOne: ['admin'],
      adminTwo: ['admin'],
    },
    { productDefaults: true },
  )) as T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const opened = await openCase(api, as, t.users, 'Subsidyfield');
  Object.assign(s, { case: opened.caseId, child: opened.child, parent: opened.parent });
  s['removal'] = await approvedRemoval(api, as, s['case']!, s['child']!);
  s['placement'] = await approvedPlacement(t, api, as, s['removal']!, ago(9));
  const providers = (
    await api()
      .get('/api/v1/provider/providers')
      .set(await as('caseworker'))
      .expect(200)
  ).body as { id: string; name: string; externalId: string }[];
  const home = providers.find((p) => p.name === 'SYN Foster Home Rowan')!;
  Object.assign(s, { provider: home.id, providerExternalId: home.externalId });
  await overrideRule(api, as, ['adminOne', 'adminTwo'], {
    key: 'casework.adoption-stop-order',
    payload: {
      ...ADOPTION_STOP_ORDER_V3,
      version: 4,
      rules: ADOPTION_STOP_ORDER_V3.rules.map((r) =>
        r.id === 'adoption-planning' ? { ...r, then: { ...r.then, requires: '' } } : r,
      ),
    },
  });
  await overrideRule(api, as, ['adminOne', 'adminTwo'], {
    key: 'casework.adoption-planning-complete',
    payload: {
      ...ADOPTION_PLANNING_COMPLETE,
      version: 2,
      rules: ADOPTION_PLANNING_COMPLETE.rules.map((r) =>
        r.id === 'disclosure' ? r : { ...r, then: { ...r.then, required: 0 } },
      ),
    },
  });
  const plan = (
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/permanency`)
      .set(await as('caseworker'))
      .send({
        childPersonId: s['child'],
        primaryGoal: 'adoption-non-relative',
        concurrentGoal: 'adoption-relative',
        goalSetOn: dateAgo(5),
        justification: 'SYN: reunification was ruled out by the court.',
        parent1PersonId: s['parent'],
      })
      .expect(201)
  ).body.id;
  await answerPlanQuestions(api, await as('caseworker'), s['case']!, plan);
  await api()
    .post(`/api/v1/casework/permanency/${plan}/transitions/submit`)
    .set(await as('caseworker'))
    .expect(201);
  expect((await decide(api, as, 'casework.permanency-plan')).status).toBe(201);
  s['adoption'] = (
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/adoptions`)
      .set(await as('caseworker'))
      .send({ childPersonId: s['child'] })
      .expect(201)
  ).body.id;
  return { t, as, api, s };
}

type Ctx = Awaited<ReturnType<typeof adoptionSubsidyTenant>>;

/** The adoption's stepper as the user sees it. */
export async function stepper(c: Ctx, who = 'caseworker') {
  return (
    await c
      .api()
      .get(`/api/v1/casework/adoptions/${c.s['adoption']}/stepper`)
      .set(await c.as(who))
      .expect(200)
  ).body;
}

/** The disclosure checklist answered, sent and approved: the adoption planning is approved (ADP3-18). */
export async function approvedPlanning(c: Ctx): Promise<void> {
  const answers = Object.fromEntries(
    ADOPTION_DISCLOSURE_V3.sections
      .flatMap((x) => x.fields)
      .filter((x) => x.type === 'radio')
      .map((x) => [x.key, 'yes']),
  );
  const version = (await stepper(c)).version;
  await c
    .api()
    .put(`/api/v1/casework/adoptions/${c.s['adoption']}/disclosure`)
    .set(await c.as('caseworker'))
    .set('If-Match', String(version))
    .send({
      answers: {
        ...answers,
        disclosedOn: dateAgo(2),
        disclosedTo: 'SYN prospective adoptive parents',
        completedBy: 'SYN Case Worker',
        siblingCount: 0,
        documentsList: 'SYN medical summary',
      },
      draft: false,
    })
    .expect(200);
  await c
    .api()
    .post(`/api/v1/casework/adoptions/${c.s['adoption']}/disclosure/submit`)
    .set(await c.as('caseworker'))
    .expect(201);
  expect((await decide(c.api, c.as, 'casework.adoption-disclosure')).status).toBe(201);
}

/** The adoptive home's two caregivers, as the provider interface sends them (the provider product). */
export async function adoptiveHousehold(c: Ctx): Promise<void> {
  const member = (pos: 1 | 2, givenName: string) => ({
    externalId: `SYN-CG-${pos}`,
    caregiverPosition: pos,
    givenName,
    familyName: 'Larchmont',
    birthDate: '1980-02-02',
    sex: pos === 1 ? 'f' : 'm',
    races: [],
    ethnicity: null,
    tribalMembership: null,
    fromOn: dateAgo(400),
    toOn: null,
  });
  await c
    .api()
    .put(`/api/v1/provider/providers/${c.s['provider']}/household`)
    .set({ ...(await c.as('adminOne')), 'If-Match': '0' })
    .send({ maritalStatus: null, members: [member(1, 'SYN Avery'), member(2, 'SYN Jordan')] })
    .expect(200);
}
