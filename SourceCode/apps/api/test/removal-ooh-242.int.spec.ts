import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ago, caseView, decide, openCase } from './oohc-flow.js';
import { startTenant, type SyntheticUser, tenantQuery, type TestTenant } from './support.js';

/**
 * Increment 242 (spec part B, B4; OOH-18 to OOH-24): the removal form's master lists and wording,
 * the reasonable-efforts multi-select with its conditional reason (a decision table), the
 * "none apply" rule, legal custody read from Court, the Disability Details band (GET HISTORY and its
 * own Save, written to the child's health records), the checklist v3 order and wording, and the
 * supervisor's review from the removal's approval trail (REJECT needs a comment). Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');
type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('Increment 242: the B4 removal form', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  let circumstances: string[] = [];
  const view = () => caseView(api, as, s['case']!);
  const body = (extra: Record<string, unknown> = {}) => ({
    childPersonId: s['child'],
    removedAt: ago(5),
    manner: 'court-ordered',
    // B4: every row is answered; Does not Apply is the default.
    circumstanceAnswers: Object.fromEntries(
      circumstances.map((k) => [k, k === 'neglect' ? 'applies' : 'does-not-apply']),
    ),
    circumstances: 'SYN: removed after the child was found alone at home.',
    noUnsafeReason: 'SYN: police removal before the assessment.',
    placedOnEntry: 'kinship-home',
    efforts: { factors: 'SYN: no adult at home.', made: ['child-care'] },
    ...extra,
  });
  const disabilities = () => `/api/v1/casework/cases/${s['case']}/children/${s['child']}/disabilities`;
  const health = async () =>
    (await tenantQuery(
      t.pool,
      t.agencyId,
      `SELECT type, afcars_condition, from_on::text, to_on::text FROM person.health_record
          WHERE person_id = $1 AND deleted_at IS NULL ORDER BY created_at`,
      [s['child']],
    )) as { type: string; afcars_condition: string | null; to_on: string | null }[];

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
      { productDefaults: true, removalChecklistRequired: true },
    )) as T;
    const opened = await openCase(api, as, t.users, 'Birchsyn');
    Object.assign(s, { case: opened.caseId, child: opened.child, parent: opened.parent });
    circumstances = (
      await api()
        .get('/api/v1/config/code-tables/removal-reason/values')
        .set(await as('caseworker'))
        .expect(200)
    ).body.map((v: { key: string }) => v.key);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('B4 lists and wording are code tables', async () => {
    const values = async (table: string) =>
      (
        await api()
          .get(`/api/v1/config/code-tables/${table}/values`)
          .set(await as('caseworker'))
          .expect(200)
      ).body.map((v: { label: string }) => v.label);
    expect((await values('placement-on-entry')).slice(0, 2)).toEqual([
      'Adult Correctional Facility',
      'Agency Foster Home',
    ]);
    expect(await values('no-efforts-reason')).toHaveLength(4);
    // The case view tells the form which answers ask the reason (the decision table, evaluated).
    expect((await view()).effortsAskingReason).toEqual(['emergent-no-efforts']);
    expect(await values('removal-form-text')).toContain('Please fill required field');
    expect(await values('disability-diagnosed')).toEqual([
      'Select Disability',
      'Exam or assessment conducted and none of the conditions apply',
    ]);
  });

  it('OOH-20: the emergent-nature answer needs a reason; "none apply" needs every item No', async () => {
    const post = async (b: object) =>
      api()
        .post(`/api/v1/casework/cases/${s['case']}/removals`)
        .set(await as('caseworker'))
        .send(b);
    const noReason = await post(
      body({ efforts: { made: ['child-care', 'emergent-no-efforts'], factors: 'SYN: factors' } }),
    );
    expect(noReason.status).toBe(422);
    expect(JSON.stringify(noReason.body)).toContain('efforts.reasonNotMade');
    expect(
      (await post(body({ efforts: { made: ['emergent-no-efforts'], reasonNotMade: 'not-a-reason' } })))
        .status,
    ).toBe(422);
    expect(
      (
        await post(
          body({ disability: { diagnosed: 'none-apply', conditions: { adhd: 'yes' }, details: {} } }),
        )
      ).status,
    ).toBe(422);
    const created = await post(
      body({
        efforts: {
          factors: 'SYN: no adult at home.',
          made: ['child-care', 'emergent-no-efforts'],
          reasonNotMade: 'imminent-danger',
        },
        disability: { diagnosed: 'none-apply', conditions: { adhd: 'no', autism: 'no' }, details: {} },
        shelterAuthorization: { completed: 'yes', completedBy: 'manual' },
      }),
    );
    expect(created.status).toBe(201);
    s['removal'] = created.body.id as string;
    const r = (await view()).removals[0];
    // No court record yet: the table's fallback (agency custody); the form no longer asks it.
    expect(r.legalCustody).toBe('agency');
    expect(r.efforts).toMatchObject({
      made: ['child-care', 'emergent-no-efforts'],
      reasonNotMade: 'imminent-danger',
      factors: 'SYN: no adult at home.',
    });
    expect(r.disability).toMatchObject({ diagnosed: 'none-apply' });
  });

  it('OOH-21: the disability band reads the profile and saves to it', async () => {
    const get = async (who = 'caseworker') =>
      (
        await api()
          .get(disabilities())
          .set(await as(who))
          .expect(200)
      ).body;
    expect(await get()).toEqual({ diagnosed: null, conditions: {} });
    // Only the family worker saves.
    await api()
      .put(disabilities())
      .set(await as('supervisor'))
      .send({ diagnosed: 'select-disability', conditions: { adhd: 'yes' } })
      .expect(403);
    await api()
      .put(disabilities())
      .set(await as('caseworker'))
      .send({ diagnosed: 'none-apply', conditions: { adhd: 'yes' } })
      .expect(422);
    const saved = await api()
      .put(disabilities())
      .set(await as('caseworker'))
      .send({
        diagnosed: 'select-disability',
        conditions: { adhd: 'yes', autism: 'unknown', hearing: 'no' },
        details: { adhd: { startOn: ago(30).slice(0, 10), evaluator: 'SYN Clinic' } },
      })
      .expect(200);
    expect(saved.body).toEqual({ diagnosed: 'select-disability', conditions: { adhd: 'yes' } });
    // Saving the same again adds nothing.
    await api()
      .put(disabilities())
      .set(await as('caseworker'))
      .send({ diagnosed: 'select-disability', conditions: { adhd: 'yes' } })
      .expect(200);
    expect((await health()).filter((h) => h.afcars_condition === 'adhd')).toHaveLength(1);
    expect(await get('supervisor')).toMatchObject({ conditions: { adhd: 'yes' } });

    // "None apply" resets every item to No: the open condition ends and the exam is recorded.
    const none = await api()
      .put(disabilities())
      .set(await as('caseworker'))
      .send({ diagnosed: 'none-apply', conditions: { adhd: 'no', autism: 'no' } })
      .expect(200);
    expect(none.body).toEqual({ diagnosed: 'none-apply', conditions: { adhd: 'no' } });
    const rows = await health();
    expect(rows.find((h) => h.afcars_condition === 'adhd')?.to_on).toBeTruthy();
    expect(rows.filter((h) => h.type === 'assessment')).toHaveLength(1);
    const audit = await tenantQuery(
      t.pool,
      t.agencyId,
      `SELECT count(*)::int AS n FROM audit.audit_event WHERE action = 'casework.removal-disabilities-saved'`,
      [],
    );
    expect((audit[0] as { n: number }).n).toBe(3);
  });

  it('OOH-23 / 24: v3 checklist order and wording; legal custody from Court; reject needs a comment', async () => {
    let r = (await view()).removals[0];
    expect(
      r.checks
        .filter((c: { key: string }) => c.key.startsWith('start-') && c.key !== 'start-checklist')
        .map((c: { label: string }) => c.label),
    ).toEqual([
      'child has an active legal custody record',
      'child is not over the age of 18',
      'Primary citizenship required',
      'birth date on or before removal date',
    ]);
    await api()
      .post(`/api/v1/court/cases/${s['case']}/custody`)
      .set(await as('caseworker'))
      .send({ childPersonId: s['child'], custodian: 'parent', fromOn: ago(5).slice(0, 10) })
      .expect(201);
    await tenantQuery(t.pool, t.agencyId, `UPDATE person.person SET citizenship = 'usa' WHERE id = $1`, [
      s['child'],
    ]);
    const sent = await api()
      .post(`/api/v1/casework/removals/${s['removal']}/transitions/submit`)
      .set(await as('caseworker'));
    expect(sent.status, JSON.stringify(sent.body)).toBe(201);
    r = (await view()).removals[0];
    expect(r.legalCustody).toBe('shared');

    // Removal History: the removal's approval trail, with the pending request's version.
    const trail = async (who: string) =>
      (
        await api()
          .get(`/api/v1/approvals/subjects/casework.removal/${s['removal']}/trail`)
          .set(await as(who))
          .expect(200)
      ).body;
    const [pending] = await trail('supervisor');
    expect(pending).toMatchObject({ kind: 'casework.removal', status: 'pending' });
    expect(typeof pending.version).toBe('number');
    const reject = async (note?: string) =>
      api()
        .post(`/api/v1/work/approvals/${pending.id}/decide`)
        .set(await as('supervisor'))
        .set('If-Match', String(pending.version))
        .send({ decision: 'return', ...(note ? { note } : {}) });
    expect((await reject()).status).toBe(422);
    expect((await reject('SYN: add the secondary caregiver.')).status).toBe(201);
    r = (await view()).removals[0];
    expect(r.status).toBe('returned');
    expect(await trail('caseworker')).toHaveLength(1);

    await api()
      .post(`/api/v1/casework/removals/${s['removal']}/transitions/submit`)
      .set(await as('caseworker'))
      .expect(201);
    expect((await decide(api, as, 'casework.removal')).status).toBe(201);
    r = (await view()).removals[0];
    expect(r.status).toBe('in-care');
    expect((await trail('supervisor')).map((x: { status: string }) => x.status)).toEqual([
      'returned',
      'approved',
    ]);
  });
});
