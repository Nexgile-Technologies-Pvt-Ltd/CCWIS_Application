import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { draftNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, tenantQuery, type TestTenant } from './support.js';

/**
 * Increment 85 (CJAMS intake "SDM" tab; prototype `intake-sdm`): the SDM screening tool is completed
 * before submit; its mandatory questions, maltreatment items and overrides drive the screening table;
 * a supervisor decision against the recommendation needs a note. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

const NO = { providerInvolved: 'no', childFatality: 'no', traffickingConcern: 'no', workerRequest: 'agree' };

describe.skipIf(!url)('SDM screening tool', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const status = (r: { status: number; body: unknown }, expected: number) =>
    expect(r.status, JSON.stringify(r.body)).toBe(expected);
  const view = async (id: string, who = 'intakeWorker') =>
    (
      await api()
        .get(`/api/v1/intake/reports/${id}`)
        .set(await as(who))
        .expect(200)
    ).body;

  beforeAll(async () => {
    t = (await startTenant(
      { intake: ROLE_GRANTS['intake']!, casesup: ROLE_GRANTS['casesup']! },
      { intakeWorker: ['intake'], supervisor: ['casesup'] },
      { productDefaults: true, sdmRequired: true },
    )) as T;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('is required before submit, drives the recommendation, and an override needs a note', async () => {
    const { report } = await draftNeglectReport(api, as);
    const sdm = async (answers: object, expected: number) => {
      const { version } = await view(report);
      return api()
        .put(`/api/v1/intake/reports/${report}/sdm`)
        .set(await as('intakeWorker'))
        .set('If-Match', String(version))
        .send({ answers })
        .expect((r) => status(r, expected));
    };
    const screening = async () =>
      (
        await api()
          .get(`/api/v1/intake/reports/${report}/screening`)
          .set(await as('intakeWorker'))
          .expect(200)
      ).body;
    const submit = async (expected: number) => {
      const v = await view(report);
      return api()
        .post(`/api/v1/intake/reports/${report}/transitions/submit`)
        .set(await as('intakeWorker'))
        .set('If-Match', String(v.version))
        .send({ supervisorId: t.users['supervisor']!.id })
        .expect((r) => status(r, expected));
    };

    // Not completed: the checklist shows it and submit is refused.
    const draft = await view(report);
    expect(draft.submitChecks.find((c: { key: string }) => c.key === 'sdm-completed')).toMatchObject({
      met: false,
    });
    expect(draft.sdm).toMatchObject({ formKey: 'cps-ir.sdm-screening', answers: null });
    expect(draft.sdm.openGroups).toContain('general-neglect');
    await submit(422);

    // The mandatory questions, and a reason for a request to the supervisor.
    await sdm({ 'gn-supervision': true, workerRequest: 'agree' }, 422);
    await sdm({ ...NO, 'gn-supervision': true, workerRequest: 'faster' }, 422);
    await sdm({ ...NO, providerInvolved: 'yes', 'gn-supervision': true }, 422);

    // Neglect without an IR factor: alternative response, 5 days.
    await sdm({ ...NO, 'gn-supervision': true }, 200);
    expect(await screening()).toMatchObject({
      pathway: 'ar',
      responseHours: 120,
      recommendation: 'screen-in',
      ruleRef: expect.stringMatching(/#sdm-ar$/),
    });
    // Sexual abuse forces IR in 24 hours; sex trafficking too.
    await sdm({ ...NO, 'sa-molestation': true }, 200);
    expect(await screening()).toMatchObject({ pathway: 'ir', responseHours: 24 });
    await sdm({ ...NO, traffickingConcern: 'yes', traffickingType: 'sex' }, 200);
    expect(await screening()).toMatchObject({ pathway: 'ir', ruleRef: expect.stringMatching(/#sdm-ir-24$/) });
    expect((await view(report)).traffickingConcern).toBe(true);
    // Only risk of harm: accepted as non-CPS. Nothing marked: screen out.
    await sdm({ ...NO, 'roh-domestic-violence': true }, 200);
    expect(await screening()).toMatchObject({ pathway: 'roh', recommendation: 'non-cps' });
    await sdm(NO, 200);
    expect(await screening()).toMatchObject({ recommendation: 'screen-out' });
    // Increment 132/142 (F4): If-Match names the report version; a stale one is a 409.
    const read = await view(report);
    const withVersion = async (v: number, expected: number) =>
      api()
        .put(`/api/v1/intake/reports/${report}/sdm`)
        .set(await as('intakeWorker'))
        .set('If-Match', String(v))
        .send({ answers: NO })
        .expect((r) => status(r, expected));
    expect((await withVersion(read.version - 1, 409)).body.code).toBe('VERSION_CONFLICT');
    await withVersion(read.version, 200);

    // A screen-out override wins over maltreatment; it is what the supervisor sees.
    await sdm(
      { ...NO, 'gn-supervision': true, overrideChoice: 'screen-out', 'so-other-jurisdiction': true },
      200,
    );
    expect(await screening()).toMatchObject({ recommendation: 'screen-out' });
    await submit(201);
    const pending = await view(report, 'supervisor');
    expect(pending).toMatchObject({ recommendedDecision: 'screen-out', status: 'pending-approval' });
    const decide = async (body: object, expected: number) => {
      const v = await view(report, 'supervisor');
      return api()
        .post(`/api/v1/intake/reports/${report}/decision`)
        .set(await as('supervisor'))
        .set('If-Match', String(v.version))
        .send(body)
        .expect((r) => status(r, expected));
    };
    await decide({ decision: 'screen-in', pathway: 'ar' }, 422);
    await decide({ decision: 'screen-in', pathway: 'ar', note: 'SYN: the family lives in this county' }, 201);
  });

  it('CJAMS catalogue: CPS response type, SEN in 48 hours, hidden answers ignored, allegation sub-types', async () => {
    const { report } = await draftNeglectReport(api, as, 'Sdmfield');
    const sdm = async (answers: object, expected = 200) => {
      const { version } = await view(report);
      return api()
        .put(`/api/v1/intake/reports/${report}/sdm`)
        .set(await as('intakeWorker'))
        .set('If-Match', String(version))
        .send({ answers })
        .expect((r) => status(r, expected));
    };
    const screening = async () =>
      (
        await api()
          .get(`/api/v1/intake/reports/${report}/screening`)
          .set(await as('intakeWorker'))
          .expect(200)
      ).body;

    // Neglect is AR; a mandatory CPS response type criterion makes it IR, keeping 5 days.
    await sdm({ ...NO, 'gn-supervision': true, 'md-severity': true });
    expect(await screening()).toMatchObject({
      pathway: 'ir',
      responseHours: 120,
      ruleRef: expect.stringMatching(/#sdm-pathway-ir$/),
    });
    // Abuse or neglect in an out-of-home placement (a group home) is a mandatory criterion too.
    await sdm({ ...NO, providerInvolved: 'yes', providerSetting: 'group-home', 'gn-supervision': true });
    expect(await screening()).toMatchObject({ pathway: 'ir' });
    // A criterion alone does not screen in.
    await sdm({ ...NO, 'df-threat': true });
    expect(await screening()).toMatchObject({ recommendation: 'screen-out' });
    // A substance-exposed newborn: non-CPS, within 48 hours. Increment 173 (CJAMS SEN document):
    // the item is ticked, read-only, by an Active SEN child on the intake; a tick sent is ignored.
    await sdm({ ...NO, 'roh-sen': true });
    expect(await screening()).toMatchObject({ recommendation: 'screen-out' });
    const child = (await view(report)).participants.find((p: { roles: string[] }) =>
      p.roles.includes('alleged-victim'),
    ).personId as string;
    const today = new Date().toISOString().slice(0, 10);
    const [{ birth_date: born }] = (await tenantQuery<{ birth_date: string }>(
      t.pool,
      t.agencyId,
      `SELECT birth_date::text AS birth_date FROM person.person WHERE id = $1`,
      [child],
    )) as [{ birth_date: string }];
    // A newborn flagged today; unflagged, the child gets the birth date back (the infant rule).
    const flag = (on: boolean) =>
      tenantQuery(
        t.pool,
        t.agencyId,
        `UPDATE person.person SET substance_exposed_newborn = $2,
           birth_date = CASE WHEN $2 THEN $3::date - 10 ELSE $4::date END,
           sen_history = jsonb_build_array(jsonb_build_object('value', $2::boolean, 'on', $3::text, 'by', 'SYN'))
         WHERE id = $1`,
        [child, on, today, born],
      );
    await flag(true);
    expect(await screening()).toMatchObject({ recommendation: 'non-cps', responseHours: 48 });
    await sdm(NO);
    expect((await view(report)).sdm.answers['roh-sen']).toBe(true);
    expect((await view(report)).sdm.facts).toEqual({ 'person.active-sen': true });
    await flag(false);
    await sdm(NO);
    expect(await screening()).toMatchObject({ recommendation: 'screen-out' });
    // Increment 97: screen-in override reasons are an admin list; Other needs the reason; any reason screens in.
    await sdm({ ...NO, overrideChoice: 'screen-in', 'screen-in-override': ['not-a-reason'] }, 422);
    await sdm({ ...NO, overrideChoice: 'screen-in', 'screen-in-override': ['other'] }, 422);
    await sdm({
      ...NO,
      overrideChoice: 'screen-in',
      'screen-in-override': ['court-order', 'other'],
      'screen-in-override-other': 'SYN: judge asked',
    });
    expect(await screening()).toMatchObject({ recommendation: 'screen-in' });
    // A follow-up answer to a question answered No is dropped.
    await sdm({ ...NO, traffickingType: 'sex', 'gn-supervision': true });
    expect(await screening()).toMatchObject({ pathway: 'ar' });
    expect((await view(report)).sdm.answers.traffickingType).toBeUndefined();

    // Sub-types: the SDM items under the type.
    const v = await view(report);
    expect(v.sdm.subtypes.neglect.map((o: { key: string }) => o.key)).toEqual(
      expect.arrayContaining(['gn-supervision', 'ab-abandoned', 'roh-sen']),
    );
    const victim = v.participants.find((p: { roles: string[] }) => p.roles.includes('alleged-victim')).id;
    const maltreator = v.participants.find((p: { roles: string[] }) =>
      p.roles.includes('alleged-maltreator'),
    ).id;
    const add = async (body: object, expected: number) =>
      api()
        .post(`/api/v1/intake/reports/${report}/allegations`)
        .set(await as('intakeWorker'))
        .send({ victimParticipantId: victim, maltreatorParticipantId: maltreator, ...body })
        .expect((r) => status(r, expected));
    await add({ type: 'neglect', subtype: 'pa-non-accidental-injury' }, 422);
    await add({ type: 'physical-abuse', subtype: 'pa-non-accidental-injury' }, 201);
    expect((await view(report)).allegations.map((a: { subtype: string | null }) => a.subtype)).toContain(
      'pa-non-accidental-injury',
    );
  });
});
