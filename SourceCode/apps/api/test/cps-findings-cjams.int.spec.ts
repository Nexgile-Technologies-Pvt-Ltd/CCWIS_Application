import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { screenedInNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 153 (CJAMS CPS-IR video 1 @62m00s–68m52s): the maltreatment allegation's lists, required
 * fields and HISTORY; the finding recorded with its "NEGLECT INDICATED" elements in one save; each
 * allegation's own explanations and the findings audit grid; the completion Status * and
 * Disposition *. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
type Entry = { field: string; current: string; previous: string; updatedBy: string; updatedOn: string };

describe.skipIf(!url)('CPS allegations and findings (CJAMS increment 153)', () => {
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
      },
      { intakeWorker: ['intake'], supervisor: ['casesup'], caseworker: ['caseworker'] },
      { productDefaults: true },
    )) as T;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('records allegation lists, findings with elements, panel explanations, their history and completion choices', async () => {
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
    await api()
      .post(`${base}/transitions/accept`)
      .set(await as('caseworker'))
      .set('If-Match', String(v0.version))
      .send({})
      .expect((r) => status(r, 201));
    const allegationId = (await view()).allegations[0].id as string;

    // Code tables as the video shows them.
    const codes = async (table: string) =>
      (
        await api()
          .get(`/api/v1/config/code-tables/${table}/values`)
          .set(await as('caseworker'))
          .expect(200)
      ).body.map((v: { key: string; label: string }) => v.label);
    expect(await codes('finding')).toEqual(['Indicated', 'Unsubstantiated', 'Ruled Out']);
    expect(await codes('cps-recommendation')).toEqual(['Recommend for closure', 'Recommend for Transfer']);
    expect(await codes('maltreatment-characteristic')).toEqual(
      expect.arrayContaining(['Lack of Supervision', 'Nutritional Deprivation', 'Drug Affected Newborns']),
    );

    // Allegation detail: Date of Incident *, Time of Incident *, Maltreatment Characteristics Comments *.
    const detail = async (body: object, expected: number) => {
      const version = ((await view()).allegations[0].detail?.version as number | undefined) ?? 0;
      return api()
        .put(`${base}/allegations/${allegationId}/detail`)
        .set(await as('caseworker'))
        .set('If-Match', String(version))
        .send(body)
        .expect((r) => status(r, expected));
    };
    const missing = await detail({ incidentStart: '2026-10-07' }, 422);
    expect(missing.body.details.map((d: { field: string }) => d.field).sort()).toEqual([
      'characteristicsComment',
      'incidentTime',
    ]);
    await detail(
      {
        incidentStart: '2026-10-07',
        incidentTime: '17:54',
        characteristicsComment: 'SYN: left alone for long periods.',
        maltreatmentCharacteristics: ['not-a-code'],
      },
      422,
    );
    await detail(
      {
        incidentStart: '2026-10-07',
        incidentTime: '17:54',
        characteristicsComment: 'SYN: left alone for long periods.',
        maltreatmentCharacteristics: ['lack-of-supervision', 'nutritional-deprivation'],
        injuryAreas: [],
        injuryCharacteristics: ['none-apparent'],
        injuryComment: 'SYN: no marks seen.',
        otherJurisdiction: false,
      },
      200,
    );
    expect((await view()).allegations[0].detail).toMatchObject({
      maltreatmentCharacteristics: ['lack-of-supervision', 'nutritional-deprivation'],
      injuryCharacteristics: ['none-apparent'],
      injuryComment: 'SYN: no marks seen.',
    });
    await detail({ providerInvolved: true, maltreatmentCharacteristics: ['lack-of-supervision'] }, 200);
    // The HISTORY: the first save and the change, newest first, as text.
    const history = (
      await api()
        .get(`${base}/allegations/${allegationId}/history`)
        .set(await as('caseworker'))
        .expect(200)
    ).body as Entry[];
    expect(history[0]).toMatchObject({ updatedBy: expect.stringMatching(/./) });
    expect(history).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          field: 'Maltreatment Characteristics',
          current: 'Lack of Supervision',
          previous: 'Lack of Supervision, Nutritional Deprivation',
        }),
        expect.objectContaining({ field: 'Provider Involved Maltreatment', current: 'Yes', previous: 'No' }),
        expect.objectContaining({ field: 'Time of Incident', current: '17:54', previous: '' }),
      ]),
    );
    // Not applicable: the starred fields are no longer needed.
    await detail({ notApplicable: true, incidentTime: null, characteristicsComment: null }, 200);
    await detail({ notApplicable: false }, 422);

    // The finding and its elements in one save (If-Match: the case version).
    const put = async (path: string, body: object, expected: number) => {
      const { version } = await view();
      return api()
        .put(`${base}/${path}`)
        .set(await as('caseworker'))
        .set('If-Match', String(version))
        .send(body)
        .expect((r) => status(r, expected));
    };
    await put(`findings/${allegationId}`, { finding: 'not-a-code' }, 422);
    await put(
      `findings/${allegationId}`,
      { finding: 'indicated', answers: { circumstances: ['harm'], childBirthDate: null } },
      200,
    );
    let forms = (await view()).findingForms;
    expect(forms.elements[allegationId]).toMatchObject({ formKey: 'cps-ir.finding-neglect-indicated' });
    // (The forms store gives a one-item list back as the item.)
    expect([forms.elements[allegationId].answers.circumstances].flat()).toEqual(['harm']);
    // No change yet: the audit grid is empty ("No Items!").
    expect(forms.audit[allegationId] ?? []).toEqual([]);
    await put(
      `findings/${allegationId}`,
      { finding: 'indicated', answers: { circumstances: ['substantial-risk'] } },
      200,
    );
    await put(`findings/${allegationId}`, { finding: 'ruled-out' }, 200);
    forms = (await view()).findingForms;
    expect(forms.elements[allegationId]).toBeUndefined();
    expect((await view()).allegations[0].finding).toMatchObject({ finding: 'ruled-out' });

    // Each allegation's explanations; a changed one shows in the audit grid.
    await put(`findings/${allegationId}/explanations`, { answers: { victims: 'SYN: first account.' } }, 200);
    await put(`findings/${allegationId}/explanations`, { answers: { victims: 'SYN: second account.' } }, 200);
    forms = (await view()).findingForms;
    expect(forms.byAllegation[allegationId]).toMatchObject({ victims: 'SYN: second account.' });
    const audit = forms.audit[allegationId] as Entry[];
    expect(audit).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'Findings', current: 'Ruled Out', previous: 'Indicated' }),
        expect.objectContaining({
          field: expect.stringContaining('Alleged Victim(s) Explanation'),
          current: 'SYN: second account.',
          previous: 'SYN: first account.',
        }),
        expect.objectContaining({
          field: expect.stringContaining('4) Circumstances'),
          current: 'During the incident, a substantial risk of harm to a child',
          previous: 'Harm to a child',
        }),
      ]),
    );

    // Completion: Status * and Disposition * (CPS-IR); retired dispositions are refused.
    const none = await api()
      .post(`${base}/transitions/request-completion`)
      .set(await as('caseworker'))
      .send({})
      .expect((r) => status(r, 422));
    expect(none.body.details.map((d: { field: string }) => d.field).sort()).toEqual([
      'recommendation',
      'status',
    ]);
    for (const body of [
      { status: 'not-a-status', recommendation: 'recommend-for-closure' },
      { status: 'completed', recommendation: 'close-no-services' },
    ])
      await api()
        .post(`${base}/transitions/request-completion`)
        .set(await as('caseworker'))
        .send(body)
        .expect((r) => status(r, 422));
  });
});
