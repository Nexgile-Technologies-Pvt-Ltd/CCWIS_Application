import { CANS_F, ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN_GRANTS } from './config-override.js';
import { instrumentAnswers } from './instrument-answers.js';
import { screenedInNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 154 (CJAMS assessment template catalogue, CPS-IR video v1 @40m38s–40m40s and the
 * Review Checklist @68m12s): every CJAMS template listed with its due days; legacy templates listed
 * but never started; licensed instruments (CANS-F) off until the agency enables them; a placeholder
 * form (date completed, completed by, summary, a case document attached) for templates whose form the
 * video never opens; and "Approved CANS-F", shown but not required, once CANS-F is enabled.
 * Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
type Entry = { template: string; dueDays: number; dueOn: string | null; legacy: boolean };
type Check = { key: string; label: string; met: boolean; optional?: boolean };

describe.skipIf(!url)('CJAMS assessment template catalogue (increment 154)', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const status = (r: { status: number; body: unknown }, expected: number) =>
    expect(r.status, JSON.stringify(r.body)).toBe(expected);

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        admin: ADMIN_GRANTS,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        adminOne: ['admin'],
        adminTwo: ['admin'],
      },
      { productDefaults: true },
    )) as T;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('lists the templates, refuses legacy and disabled ones, and records a placeholder form', async () => {
    const { investigationId } = await screenedInNeglectReport(api, as, t.users['caseworker']!.id);
    const base = `/api/v1/investigation/cases/${investigationId}`;
    const view = async () =>
      (
        await api()
          .get(base)
          .set(await as('caseworker'))
          .expect(200)
      ).body;
    const v0 = await view();
    const catalogue = v0.assessmentCatalogue as Entry[];
    const byKey = Object.fromEntries(catalogue.map((e) => [e.template, e]));
    // The CJAMS order. Increment 212: CANS-F, CANS out-of-home and LAP are on; NCFAS stays legacy.
    expect(catalogue.map((e) => e.template).slice(0, 7)).toEqual([
      'pads',
      'bid-educational-placement',
      'cans-ohp',
      'cans-f',
      'home-health-report',
      'lap',
      // Increment 201 (A-17): a legacy template is listed only where the case has instances of it.
      'md-family-risk-reassessment',
    ]);
    expect(byKey['cans-f']).toMatchObject({ dueDays: 60, legacy: false });
    expect(byKey['ncfas']).toBeUndefined();
    expect(byKey['dv-lethality-legacy']).toBeUndefined();
    // Increment 201 (A-3): the out-of-home types are listed but not offered without an out-of-home program.
    expect(byKey['bid-educational-placement']).toMatchObject({
      offered: false,
      programAreas: ['out-of-home'],
    });
    expect(byKey['safe-c']).toMatchObject({ offered: true, count: 0, lastStatus: null });
    expect(byKey['md-family-risk-reassessment']).toMatchObject({ dueDays: 60, legacy: false });
    expect(byKey['safe-c-ohp']).toMatchObject({ dueDays: 0, dueOn: null, offered: false });
    expect(byKey['safe-c']!.dueDays).toBe(10);

    await api()
      .post(`${base}/transitions/accept`)
      .set(await as('caseworker'))
      .set('If-Match', String(v0.version))
      .send({})
      .expect((r) => status(r, 201));
    const submit = async (body: object, expected: number) =>
      api()
        .post(`${base}/assessments`)
        .set(await as('caseworker'))
        .send(body)
        .expect((r) => status(r, expected));

    const legacy = await submit({ type: 'risk-assessment-legacy', answers: {} }, 422);
    expect(legacy.body.details[0]).toMatchObject({ code: 'LEGACY_TEMPLATE' });
    // NCFAS, the legacy family functioning tool, stays read-only (increment 212).
    const off = await submit({ type: 'ncfas', answers: {} }, 422);
    expect(off.body.details[0]).toMatchObject({ code: 'LEGACY_TEMPLATE' });

    // The placeholder form: date completed and summary required; the attachment is a case document.
    const missing = await submit({ type: 'shelter-care-authorization', answers: {} }, 422);
    expect(missing.body.details.map((d: { message: string }) => d.message)).toEqual(
      expect.arrayContaining(['Please select Date Completed', 'Please enter Summary']),
    );
    const answers = { completedOn: '2026-10-20', summary: 'SYN: home health visit reviewed.' };
    await submit(
      {
        type: 'shelter-care-authorization',
        answers: { ...answers, attachment: '00000000-0000-4000-8000-000000000154' },
      },
      422,
    );
    const [doc] = await tenantQuery<{ id: string }>(
      t.pool,
      t.agencyId,
      `WITH c AS (
           INSERT INTO documents.document_category (id, agency_id, key, label, retention_class, created_by, updated_by)
           VALUES (gen_random_uuid(), $1, 'syn-assessment-forms', 'SYN assessment forms', 'case', $3, $3)
           RETURNING id)
         INSERT INTO documents.document (id, agency_id, category_id, subject_type, subject_id, title,
           content_type, object_key, source, created_by, updated_by)
         SELECT gen_random_uuid(), $1, c.id, 'investigation.case', $2, 'SYN home health report',
           'application/pdf', 'syn/' || gen_random_uuid(), 'uploaded', $3, $3 FROM c
         RETURNING id`,
      [t.agencyId, investigationId, t.users['caseworker']!.id],
    );
    const done = await submit(
      { type: 'shelter-care-authorization', answers: { ...answers, attachment: doc!.id } },
      201,
    );
    expect(done.body.result).toBe('');
    const items = (await view()).assessments as { type: string; status: string }[];
    expect(items).toContainEqual(
      expect.objectContaining({ type: 'shelter-care-authorization', status: 'submitted' }),
    );
  });

  it('CANS-F is offered (60 days) and "Approved CANS-F" is shown, not required (on since increment 212)', async () => {
    const { investigationId, child, parent } = await screenedInNeglectReport(
      api,
      as,
      t.users['caseworker']!.id,
      'Syncansf',
    );
    const base = `/api/v1/investigation/cases/${investigationId}`;
    const view = async () =>
      (
        await api()
          .get(base)
          .set(await as('caseworker'))
          .expect(200)
      ).body;
    const v0 = await view();
    expect((v0.assessmentCatalogue as Entry[]).find((e) => e.template === 'cans-f')).toMatchObject({
      dueDays: 60,
      legacy: false,
    });
    const cansF = async () =>
      ((await view()).prerequisites as Check[]).find((p) => p.key === 'optional-assessment:cans-f');

    await api()
      .post(`${base}/transitions/accept`)
      .set(await as('caseworker'))
      .set('If-Match', String(v0.version))
      .send({})
      .expect((r) => status(r, 201));
    expect(await cansF()).toMatchObject({ label: 'Approved CANS-F', met: false, optional: true });
    await api()
      .post(`${base}/assessments`)
      .set(await as('caseworker'))
      .send({
        type: 'cans-f',
        answers: instrumentAnswers(CANS_F, { 'case.persons': parent, 'case.children': child }),
      })
      .expect((r) => status(r, 201));
    const list = await api()
      .get('/api/v1/work/approvals')
      .set(await as('supervisor'))
      .expect(200);
    const item = list.body.find(
      (a: { kind: string; link: string }) =>
        a.kind === 'investigation.assessment' && a.link.includes(investigationId),
    );
    await api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as('supervisor'))
      .set('If-Match', String(item.version))
      .send({ decision: 'approve', note: 'SYN review' })
      .expect((r) => status(r, 201));
    expect(await cansF()).toMatchObject({ met: true });
  });
});
