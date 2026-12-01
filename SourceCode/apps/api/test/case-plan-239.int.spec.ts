import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, addMonths } from '../src/modules/casework/internal/ooh-requirements.js';
import { approvedRemoval, caseView, decide, openCase } from './oohc-flow.js';
import { startTenant, type SyntheticUser, tenantQuery, type TestTenant } from './support.js';

/**
 * Increment 239 (OOH-45, OOH-46; B11 case plan sections; B15 6-month review): the case plan of a
 * child in out-of-home care, from the time frame to the supervisor's approval, with the automatic
 * sections read from the case record and the checklist ticked by the case plan fact source.
 * Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');
type T = TestTenant & { users: Record<string, SyntheticUser> };
type Field = {
  field: string;
  status: string;
  text: string | null;
  items: { label: string }[];
  sourceLabel: string;
};
type Version = {
  id: string;
  version: number;
  versionNo: number;
  status: string;
  timeFrame: string;
  periodFrom: string;
  periodTo: string | null;
  sections: Record<string, Field[]>;
  checks: { key: string; met: boolean }[];
  approval: { id: string; version: number } | null;
  reviewDueOn: string | null;
  reviewStatus: string | null;
};

const ANSWERS = Object.fromEntries(
  Array.from({ length: 10 }, (_, i) => [`q${i + 1}`, `SYN answer ${i + 1}.`]),
);

describe.skipIf(!url)('Increment 239: the case plan', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const view = async (who = 'caseworker') =>
    (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}/case-plans`)
        .set(await as(who))
        .expect(200)
    ).body;
  const field = (v: Version, section: string, key: string) =>
    v.sections[section]!.find((f) => f.field === key)!;
  const casePlanItem = async (list: 'first60' | 'ongoing', key: string) => {
    const summary = (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}/out-of-home/requirements`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    return summary.children[0].checklists[list].find((i: { item: string }) => i.item === key);
  };

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        director: ROLE_GRANTS['director']!,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        director: ['director'],
      },
      { productDefaults: true },
    )) as T;
    const opened = await openCase(api, as, t.users, 'Cedarsyn');
    Object.assign(s, { case: opened.caseId, child: opened.child, parent: opened.parent });
    await tenantQuery(
      t.pool,
      t.agencyId,
      `UPDATE person.person SET birth_date = current_date - 3000 WHERE id = $1`,
      [s['child']],
    );
  });

  afterAll(async () => {
    await t?.close();
  });

  it('lists the time frames and sub-tabs; a child not removed has no case plan', async () => {
    const v = await view();
    expect(v.timeFrames[0]).toMatchObject({ frame: '0-60-days', label: '0–60 days', fromDay: 0, toDay: 60 });
    expect(v.sections.map((x: { label: string }) => x.label)).toEqual([
      'Social History',
      'Permanency Progress',
      'Service Plan',
      'Legacy YTP',
      'Youth Transition Plan',
      'Case Plan Questions',
    ]);
    expect(v.questions.sections[0].fields[6].label).toBe('7. List mandates of court order');
    expect(v.versions).toEqual([]);
    const refused = await api()
      .post(`/api/v1/casework/cases/${s['case']}/case-plans`)
      .set(await as('caseworker'))
      .send({ childPersonId: s['child'], timeFrame: '0-60-days' })
      .expect(422);
    expect(refused.body.details[0]).toMatchObject({ field: 'childPersonId', code: 'NOT_IN_CARE' });
  });

  it('Create: a Draft for the time frame, counted from the removal, pulling from the case record', async () => {
    await approvedRemoval(api, as, s['case']!, s['child']!);
    for (const text of ['SYN earlier history.', 'SYN current history.'])
      await api()
        .post(`/api/v1/casework/cases/${s['case']}/records/social-history`)
        .set(await as('caseworker'))
        .send({
          answers: {
            child: s['child'],
            placement: text,
            familyHistory: 'SYN family history.',
            childDescription: 'SYN description of the child on entry.',
          },
        })
        .expect(201);
    expect(
      (
        await api()
          .post(`/api/v1/casework/cases/${s['case']}/case-plans`)
          .set(await as('caseworker'))
          .send({ childPersonId: s['child'], timeFrame: 'not-a-frame' })
          .expect(422)
      ).body.details[0].code,
    ).toBe('UNKNOWN_TIME_FRAME');
    const created = await api()
      .post(`/api/v1/casework/cases/${s['case']}/case-plans`)
      .set(await as('caseworker'))
      .send({ childPersonId: s['child'], timeFrame: '0-60-days' })
      .expect(201);
    expect(created.body).toMatchObject({ status: 'draft', versionNo: 1 });
    s['plan'] = created.body.id;
    const v = (await view()).versions[0] as Version;
    const removalOn = (await view()).children[0].removalOn as string;
    expect(v).toMatchObject({ status: 'draft', periodFrom: removalOn, periodTo: addDays(removalOn, 60) });
    expect(field(v, 'social-history', 'placement')).toMatchObject({
      status: 'ok',
      text: 'SYN current history.',
    });
    expect(field(v, 'social-history', 'placement').sourceLabel).toMatch(/^Social history/);
    expect(field(v, 'permanency-progress', 'removal').status).toBe('ok');
    expect(field(v, 'permanency-progress', 'currentPlacement').status).toBe('empty');
    expect(field(v, 'legacy-ytp', 'legacy').status).toBe('ok');
    // The youth is 8: the youth transition plan does not apply.
    expect(field(v, 'youth-transition-plan', 'transitionPlan').status).toBe('not-applicable');
    expect(v.checks.find((c) => c.key === 'questions-answered')?.met).toBe(false);
    // One version in progress per child.
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/case-plans`)
      .set(await as('caseworker'))
      .send({ childPersonId: s['child'], timeFrame: '61-days-6-months' })
      .expect(422);
  });

  it('Save keeps a draft; the paper-plane button needs every answer, then goes to the supervisor', async () => {
    let v = (await view()).versions[0] as Version;
    const saved = await api()
      .put(`/api/v1/casework/case-plans/${s['plan']}`)
      .set(await as('caseworker'))
      .set('If-Match', String(v.version))
      .send({ answers: { q7: 'SYN court order mandates.' } })
      .expect(200);
    await api()
      .put(`/api/v1/casework/case-plans/${s['plan']}`)
      .set(await as('caseworker'))
      .set('If-Match', String(v.version))
      .send({ answers: { q7: 'SYN stale.' } })
      .expect(409);
    const blocked = await api()
      .post(`/api/v1/casework/case-plans/${s['plan']}/transitions/submit`)
      .set(await as('caseworker'))
      .expect(422);
    expect(blocked.body.details.map((d: { field: string }) => d.field)).toEqual(['questions-answered']);
    await api()
      .put(`/api/v1/casework/case-plans/${s['plan']}`)
      .set(await as('caseworker'))
      .set('If-Match', String(saved.body.version))
      .send({ answers: ANSWERS })
      .expect(200);
    await api()
      .post(`/api/v1/casework/case-plans/${s['plan']}/transitions/submit`)
      .set(await as('caseworker'))
      .expect(201);
    v = (await view()).versions[0] as Version;
    expect(v).toMatchObject({ status: 'submitted', approval: null });
    const sup = (await view('supervisor')).versions[0] as Version;
    expect(sup.approval).toBeTruthy();
    // Submitted: no more edits.
    await api()
      .put(`/api/v1/casework/case-plans/${s['plan']}`)
      .set(await as('caseworker'))
      .send({ answers: ANSWERS })
      .expect(422);
  });

  it('returned, sent again and approved: the checklist and the case plan timer are met; review in 6 months', async () => {
    expect((await decide(api, as, 'casework.case-plan', 'return')).status).toBe(201);
    expect(((await view()).versions[0] as Version).status).toBe('returned');
    expect((await casePlanItem('first60', 'case-plan')).status).toBe('due');
    await api()
      .post(`/api/v1/casework/case-plans/${s['plan']}/transitions/submit`)
      .set(await as('caseworker'))
      .expect(201);
    expect((await decide(api, as, 'casework.case-plan')).status).toBe(201);
    const v = (await view()).versions[0] as Version;
    const today = (await view()).today as string;
    expect(v).toMatchObject({ status: 'approved', reviewDueOn: addMonths(today, 6), reviewStatus: 'due' });
    expect((await casePlanItem('first60', 'case-plan')).status).toBe('done');
    expect((await casePlanItem('ongoing', 'case-plan-review')).status).toBe('done');
    const timers = (await caseView(api, as, s['case']!)).timers.map((x: { key: string }) => x.key);
    expect(timers).not.toContain('case-plan-due');
    expect(timers).toContain(`case-plan-review:${s['child']}`);
  });

  it('the next version replaces the approved one once approved; the review timer restarts', async () => {
    const next = await api()
      .post(`/api/v1/casework/cases/${s['case']}/case-plans`)
      .set(await as('caseworker'))
      .send({ childPersonId: s['child'], timeFrame: '61-days-6-months' })
      .expect(201);
    expect(next.body.versionNo).toBe(2);
    await api()
      .put(`/api/v1/casework/case-plans/${next.body.id}`)
      .set(await as('caseworker'))
      .set('If-Match', String(next.body.version))
      .send({ answers: ANSWERS })
      .expect(200);
    await api()
      .post(`/api/v1/casework/case-plans/${next.body.id}/transitions/submit`)
      .set(await as('caseworker'))
      .expect(201);
    expect((await decide(api, as, 'casework.case-plan')).status).toBe(201);
    const versions = (await view()).versions as Version[];
    expect(versions.map((x) => [x.versionNo, x.status])).toEqual([
      [2, 'approved'],
      [1, 'superseded'],
    ]);
    const timers = (await caseView(api, as, s['case']!)).timers.filter(
      (x: { key: string }) => x.key === `case-plan-review:${s['child']}`,
    );
    expect(timers).toHaveLength(1);
  });

  it('only the case’s workers create and save; a stranger may not read', async () => {
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/case-plans`)
      .set(await as('intakeWorker'))
      .send({ childPersonId: s['child'], timeFrame: '6-12-months' })
      .expect(403);
    await api()
      .get(`/api/v1/casework/cases/${s['case']}/case-plans`)
      .set(await as('intakeWorker'))
      .expect(403);
  });
});
