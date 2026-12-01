import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { screenedInNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 20 (model2.json `rfs-foster-care-services`; 45 CFR 1356.21(g)(2)): an approved removal
 * starts the 60-day case plan timer, which an approved service plan satisfies; a hospital stay adds
 * a hospitalization to the child's health history and ends with the stay. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('Foster care services: case plan due and hospital stays', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const approve = async (kind: string) => {
    const list = await api()
      .get('/api/v1/work/approvals')
      .set(await as('director'))
      .expect(200);
    const item = list.body.find((a: { kind: string }) => a.kind === kind);
    expect(item, `pending ${kind}`).toBeTruthy();
    await api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as('director'))
      .set('If-Match', String(item.version))
      .send({ decision: 'approve', note: 'Synthetic review note' })
      .expect(201);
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
    const opened = await screenedInNeglectReport(api, as, t.users['caseworker']!.id);
    s['child'] = opened.child;
    s['parent'] = opened.parent;
    const inv = `/api/v1/investigation/cases/${opened.investigationId}`;
    await api()
      .post(`${inv}/transitions/accept`)
      .set(await as('caseworker'))
      .expect(201);
    await api()
      .post(`${inv}/requests`)
      .set(await as('caseworker'))
      .send({ kind: 'service-connection', note: 'SYN: removal expected' })
      .expect(201);
    await approve('investigation.case-request');
    s['case'] = (
      await api()
        .get(inv)
        .set(await as('caseworker'))
        .expect(200)
    ).body.connectedServiceCase.id;
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/transitions/assign`)
      .set(await as('supervisor'))
      .send({ workerId: t.users['caseworker']!.id })
      .expect(201);
  });

  afterAll(async () => {
    await t?.close();
  });

  const caseView = async () =>
    (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
  const timerKeys = async () => (await caseView()).timers.map((x: { key: string }) => x.key) as string[];
  const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
  const health = async () =>
    (
      await api()
        .get(`/api/v1/persons/${s['child']}/profile`)
        .set(await as('supervisor'))
        .expect(200)
    ).body.sections.health.items as { type: string; fromOn: string | null; toOn: string | null }[];

  it('an approved removal starts the 60-day case plan timer from the removal', async () => {
    expect(await timerKeys()).not.toContain('case-plan-due');
    const removedAt = ago(24);
    s['removal'] = (
      await api()
        .post(`/api/v1/casework/cases/${s['case']}/removals`)
        .set(await as('caseworker'))
        .send({
          childPersonId: s['child'],
          removedAt,
          manner: 'court-ordered',
          reasons: ['neglect'],
          caretakerStructure: 'single-female',
          legalCustody: 'agency',
          circumstances: 'SYN: removed after the child was found alone.',
          noUnsafeReason: 'SYN: emergency removal before the safety assessment.',
        })
        .expect(201)
    ).body.id as string;
    await api()
      .post(`/api/v1/casework/removals/${s['removal']}/transitions/submit`)
      .set(await as('caseworker'))
      .expect(201);
    await approve('casework.removal');
    const timer = (await caseView()).timers.find((x: { key: string }) => x.key === 'case-plan-due');
    expect(timer).toBeTruthy();
    expect(timer.label).toMatch(/^Case plan due after removal · SVC-/);
    expect(new Date(timer.dueAt).getTime() - new Date(removedAt).getTime()).toBe(60 * 86_400_000);
  });

  it('an approved service plan satisfies the case plan timer', async () => {
    const plan = (
      await api()
        .post(`/api/v1/casework/cases/${s['case']}/plans`)
        .set(await as('caseworker'))
        .send({
          name: 'SYN Family Service Plan',
          startOn: '2026-10-01',
          endOn: '2027-04-30',
          beneficiaryPersonIds: [s['parent']!],
        })
        .expect(201)
    ).body;
    const add = async (body: object) =>
      (
        await api()
          .post(`/api/v1/casework/plans/${plan.id}/items`)
          .set(await as('caseworker'))
          .send(body)
          .expect(201)
      ).body.id as string;
    const goal = await add({
      kind: 'goal',
      code: 'safely-at-home',
      status: 'in-progress',
      text: 'SYN: the child returns home safely',
    });
    const objective = await add({
      kind: 'objective',
      parentId: goal,
      text: 'SYN: safe supervision at home',
      status: 'in-progress',
    });
    await add({
      kind: 'action',
      status: 'in-progress',
      parentId: objective,
      text: 'SYN: parenting classes',
      responsible: 'Parent',
      beneficiaryPersonIds: [s['parent']],
      responsiblePersonId: s['parent'],
      startOn: '2026-10-20',
      endOn: '2027-01-20',
    });
    // Increment 123 (rfs.service-plan v2): every child on the case needs a candidacy determination.
    // A new determination is an upsert: If-Match 0.
    await api()
      .put(`/api/v1/casework/plans/${plan.id}/candidacy/${s['child']}`)
      .set(await as('caseworker'))
      .set('If-Match', '0')
      .send({
        track: 'traditional',
        candidate: false,
        determinedOn: '2026-10-20',
        criteria: ['prior-child-welfare'],
        ebpReferral: false,
        familyFirstAttested: false,
      })
      .expect(200);
    // The plan's candidacy form names the plan's version.
    const { version } = (await caseView()).plan;
    await api()
      .put(`/api/v1/casework/plans/${plan.id}/candidacy`)
      .set(await as('caseworker'))
      .set('If-Match', String(version))
      .send({
        answers: {
          candidate: false,
          criterion: 'prior-child-welfare',
          practice: 'in-home-parent-skills',
          rationale: 'SYN: the child is already in care.',
        },
      })
      .expect(200);
    await api()
      .post(`/api/v1/casework/plans/${plan.id}/transitions/submit`)
      .set(await as('caseworker'))
      .expect(201);
    await approve('casework.service-plan');
    expect(await timerKeys()).not.toContain('case-plan-due');
  });

  it('a child in care missing a required identifier is flagged (increment 25, Q10-2)', async () => {
    const child = async () =>
      (
        await api()
          .get(`/api/v1/casework/cases/${s['case']}`)
          .set(await as('caseworker'))
          .expect(200)
      ).body.members.find((m: { personId: string }) => m.personId === s['child']);
    expect((await child()).missingIdentifiers).toEqual(['ssn', 'medicaid']);
    await api()
      .post(`/api/v1/persons/${s['child']}/sections/identifiers`)
      .set(await as('caseworker'))
      .send({ type: 'medicaid', value: 'SYN00012345' })
      .expect(201);
    expect((await child()).missingIdentifiers).toEqual(['ssn']);
  });

  it('a hospital stay adds a hospitalization to the child’s health history and ends with it', async () => {
    const stay = (
      await api()
        .post(`/api/v1/casework/removals/${s['removal']}/living-arrangements`)
        .set(await as('caseworker'))
        .send({
          type: 'hospital',
          startAt: ago(6),
          note: 'SYN: observation after a fall.',
          // Increment 176: the CJAMS hospitalization details; the record follows the approval.
          details: {
            hospitalization: {
              hospitalName: 'SYN General',
              phone: '555-0100',
              reason: 'injury',
              overstay: 'no',
            },
          },
        })
        .expect(201)
    ).body.id as string;
    expect(await health()).toEqual([]);
    await approve('casework.living-arrangement');
    let items = await health();
    expect(items).toEqual([expect.objectContaining({ type: 'hospitalization', toOn: null })]);
    expect(items[0]!.fromOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    await api()
      .post(`/api/v1/casework/living-arrangements/${stay}/end`)
      .set(await as('caseworker'))
      .send({ endAt: ago(1) })
      .expect(201);
    items = await health();
    expect(items[0]!.toOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
