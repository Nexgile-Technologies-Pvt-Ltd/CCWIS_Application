import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { expect } from 'vitest';
import { ADMIN_GRANTS } from './config-override.js';
import { applicationAnswers, signApplication } from './guardianship-application-269.js';
import { answerPlanQuestions } from './permanency-b10.js';
import { screenedInNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

export type GapTenant = TestTenant & { users: Record<string, SyntheticUser> };
const day = 86_400_000;
export const ago = (days: number) => new Date(Date.now() - days * day).toISOString();
export const dateAgo = (days: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(Date.now() - days * day));

/**
 * Increment 274: a synthetic tenant with a child placed with a relative for 220 days, an approved
 * guardianship permanency plan and guardianship planning started, the application saved (not sent).
 * The same flow as guardianship.int.spec.ts, kept apart so the agreement spec runs on its own.
 */
export async function gapTenant() {
  const t = (await startTenant(
    {
      intake: ROLE_GRANTS['intake']!,
      casesup: ROLE_GRANTS['casesup']!,
      caseworker: ROLE_GRANTS['caseworker']!,
      director: ROLE_GRANTS['director']!,
      // The payees fix: the subsidy payment run (finance worker, fiscal supervisor).
      finworker: ROLE_GRANTS['finworker']!,
      fiscalsup: ROLE_GRANTS['fiscalsup']!,
      admin: ADMIN_GRANTS,
    },
    {
      intakeWorker: ['intake'],
      supervisor: ['casesup'],
      caseworker: ['caseworker'],
      director: ['director'],
      finWorker: ['finworker'],
      fiscalSupervisor: ['fiscalsup'],
      adminOne: ['admin'],
      adminTwo: ['admin'],
    },
    { productDefaults: true },
  )) as GapTenant;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const cw = () => as('caseworker');
  const approve = async (kind: string, by = 'director') => {
    const list = await api()
      .get('/api/v1/work/approvals')
      .set(await as(by))
      .expect(200);
    const item = list.body.find((a: { kind: string }) => a.kind === kind);
    expect(item, `pending ${kind}`).toBeTruthy();
    await api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as(by))
      .set('If-Match', String(item.version))
      .send({ decision: 'approve', note: 'Synthetic review note' })
      .expect(201);
  };
  const s: Record<string, string> = {};
  await tenantQuery(
    t.pool,
    t.agencyId,
    `INSERT INTO provider.provider_ref (id, agency_id, external_id, name, type, licence_status, capacity, created_by, updated_by)
     VALUES (gen_random_uuid(), $1, 'SYN-PRV-274', 'SYN Kin Home Aspen', 'kin-home', 'licensed', 2, $2, $2)`,
    [t.agencyId, t.users['supervisor']!.id],
  );
  const opened = await screenedInNeglectReport(api, as, t.users['caseworker']!.id);
  s['child'] = opened.child;
  const inv = `/api/v1/investigation/cases/${opened.investigationId}`;
  await api()
    .post(`${inv}/transitions/accept`)
    .set(await cw())
    .expect(201);
  await api()
    .post(`${inv}/requests`)
    .set(await cw())
    .send({ kind: 'service-connection', note: 'SYN: removal expected' })
    .expect(201);
  await approve('investigation.case-request');
  s['case'] = (
    await api()
      .get(inv)
      .set(await cw())
      .expect(200)
  ).body.connectedServiceCase.id;
  await api()
    .post(`/api/v1/casework/cases/${s['case']}/transitions/assign`)
    .set(await as('supervisor'))
    .send({ workerId: t.users['caseworker']!.id })
    .expect(201);
  const removal = (
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/removals`)
      .set(await cw())
      .send({
        childPersonId: s['child'],
        removedAt: ago(230),
        manner: 'court-ordered',
        reasons: ['neglect'],
        caretakerStructure: 'single-female',
        legalCustody: 'agency',
        circumstances: 'SYN: removed after the child was found alone.',
        noUnsafeReason: 'SYN: emergency removal before the safety assessment.',
      })
      .expect(201)
  ).body.id;
  await api()
    .post(`/api/v1/casework/removals/${removal}/transitions/submit`)
    .set(await cw())
    .expect(201);
  await approve('casework.removal');
  const provider = (
    await api()
      .get('/api/v1/provider/providers')
      .set(await cw())
      .expect(200)
  ).body.find((p: { name: string }) => p.name === 'SYN Kin Home Aspen').id;
  await api()
    .post(`/api/v1/casework/removals/${removal}/placements`)
    .set(await cw())
    .send({
      providerId: provider,
      setting: 'foster-family-relative',
      startAt: ago(220),
      justification: 'SYN: the relative home keeps the child with family.',
    })
    .expect(201);
  await approve('casework.placement');
  const plan = (
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/permanency`)
      .set(await cw())
      .send({
        childPersonId: s['child'],
        primaryGoal: 'guardianship',
        concurrentGoal: 'relative',
        goalSetOn: dateAgo(60),
        justification: 'SYN: reunification and adoption were ruled out by the court.',
        parent1PersonId: opened.parent,
      })
      .expect(201)
  ).body.id;
  await answerPlanQuestions(api, await cw(), s['case']!, plan);
  await api()
    .post(`/api/v1/casework/permanency/${plan}/transitions/submit`)
    .set(await cw())
    .expect(201);
  await approve('casework.permanency-plan');
  s['guardianship'] = (
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/guardianships`)
      .set(await cw())
      .send({ childPersonId: s['child'] })
      .expect(201)
  ).body.id;
  const list = async () =>
    (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}/guardianships`)
        .set(await cw())
        .expect(200)
    ).body[0];
  const first = await list();
  await api()
    .put(`/api/v1/casework/guardianships/${s['guardianship']}`)
    .set(await cw())
    .set('If-Match', String(first.version))
    .send({
      guardianProviderId: provider,
      applicationOn: dateAgo(30),
      maritalStatus: 'single',
      jurisdiction: 'intra',
    })
    .expect(200);
  const g = await list();
  await api()
    .put(`/api/v1/casework/guardianships/${g.id}/application`)
    .set(await cw())
    .set('If-Match', String(g.version))
    .send({
      // Increment 269: the application form v3 and its signatures.
      answers: applicationAnswers(dateAgo),
    })
    .expect(200);
  for (const signer of ['primary', 'director'] as const)
    await signApplication(api, await cw(), g.id, signer, 'SYN Signer').expect(200);
  return { t, as, api, cw, approve, s };
}
