import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applicationAnswers, signApplication } from './guardianship-application-269.js';
import { ago, approvedRemoval, decide, openCase } from './oohc-flow.js';
import { answerPlanQuestions } from './permanency-b10.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 269 (GAP1-18…1-24, 1-28, 1-29, 1-32, 1-44, 1-46; GAP2-5): the guardianship application.
 * The guardians come from the child's current placement when its structure allows guardianship
 * assistance (identity block with the SSN's last four, full number on an audited reveal); the
 * signatures are typed or drawn; sending checks the form, the secondary guardian's answers and the
 * signatures (or "signed on paper"); files are accepted only after sending; a paper-signed
 * application is approved only with its signed copy; the step keeps its approval history
 * (Denied with the reason, then Approved). Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
const s3 = process.env['S3_ENDPOINT'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const DAY = 86_400_000;
const dateAgo = (days: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(Date.now() - days * DAY));
const FILE = Buffer.from('%PDF-1.4\nSYN signed guardianship application\n%%EOF\n');

describe.skipIf(!url)('Guardianship application (increment 269)', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const cw = () => as('caseworker');
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const g = async () =>
    (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}/guardianships`)
        .set(await cw())
        .expect(200)
    ).body[0];
  const save = async (answers: object, status = 200) => {
    const current = await g();
    return api()
      .put(`/api/v1/casework/guardianships/${current.id}/application`)
      .set(await cw())
      .set('If-Match', String(current.version))
      .send({ answers })
      .expect(status);
  };
  const submit = async (status: number) =>
    api()
      .post(`/api/v1/casework/guardianships/${s['g']}/application/submit`)
      .set(await cw())
      .expect(status);
  const uploadRequest = async (status: number) =>
    api()
      .post('/api/v1/documents/upload-requests')
      .set(await cw())
      .send({
        categoryKey: 'signed-agreements',
        subjectType: 'casework.gap-application',
        subjectId: s['g'],
        title: 'SYN signed application.pdf',
        contentType: 'application/pdf',
        sizeBytes: FILE.length,
      })
      .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(status));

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
      {
        productDefaults: true,
        ...(s3
          ? {
              config: {
                DOCUMENT_SCANNER: 'dev-skip',
                S3_ENDPOINT: s3,
                S3_BUCKET: process.env['S3_BUCKET'] ?? 'ccwis-documents',
                S3_REGION: 'us-east-1',
                ...(process.env['S3_ACCESS_KEY'] ? { S3_ACCESS_KEY: process.env['S3_ACCESS_KEY'] } : {}),
                ...(process.env['S3_SECRET_KEY'] ? { S3_SECRET_KEY: process.env['S3_SECRET_KEY'] } : {}),
              },
            }
          : {}),
      },
    )) as T;
    const by = t.users['supervisor']!.id;
    await tenantQuery(
      t.pool,
      t.agencyId,
      `INSERT INTO provider.provider_ref (id, agency_id, external_id, name, type, licence_status, capacity, address, county, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, 'SYN-PRV-269', 'SYN Kin Home Alder', 'kin-home', 'licensed', 2, '1 Synthetic Way, Syntown', 'syn-county', $2, $2)`,
      [t.agencyId, by],
    );
    for (const [pos, given, birth, ssn] of [
      [1, 'Primary', '1984-08-23', 'SYN0008113'],
      [2, 'Second', '1985-08-14', 'SYN0006312'],
    ] as const)
      await tenantQuery(
        t.pool,
        t.agencyId,
        `INSERT INTO provider.provider_member (id, agency_id, provider_ref_id, external_id, caregiver_position, given_name, family_name, birth_date, ssn, from_on, created_by, updated_by)
         SELECT gen_random_uuid(), $1, id, $2, $3, $4, 'Synguardian', $5, $6, '2020-01-01', $7, $7
           FROM provider.provider_ref WHERE external_id = 'SYN-PRV-269'`,
        [t.agencyId, `SYN-M-${pos}`, pos, given, birth, ssn, by],
      );
    const opened = await openCase(api, as, t.users, 'Synapplication');
    Object.assign(s, { case: opened.caseId, child: opened.child });
    const removal = await approvedRemoval(api, as, opened.caseId, opened.child, { removedAt: ago(230) });
    const providers = (
      await api()
        .get('/api/v1/provider/providers')
        .set(await cw())
        .expect(200)
    ).body;
    s['provider'] = providers.find((p: { name: string }) => p.name === 'SYN Kin Home Alder').id;
    await api()
      .post(`/api/v1/casework/removals/${removal}/placements`)
      .set(await cw())
      .send({
        providerId: s['provider'],
        setting: 'foster-family-relative',
        details: { structure: 'relative-foster-care' },
        startAt: ago(220),
        justification: 'SYN: the relative home keeps the child with family.',
      })
      .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(201));
    expect((await decide(api, as, 'casework.placement')).status).toBe(201);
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
    expect((await decide(api, as, 'casework.permanency-plan')).status).toBe(201);
    s['g'] = (
      await api()
        .post(`/api/v1/casework/cases/${s['case']}/guardianships`)
        .set(await cw())
        .send({ childPersonId: s['child'] })
        .expect(201)
    ).body.id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('fills in the guardians from the placement and reveals the SSN only on request (audited)', async () => {
    const info = (await g()).applicationInfo;
    expect(info.identity).toMatchObject({
      source: 'placement',
      placement: { structure: 'relative-foster-care', allowed: true },
      primary: {
        providerId: 'SYN-PRV-269',
        name: 'Primary Synguardian',
        birthDate: '1984-08-23',
        ssnLast4: '8113',
        address: '1 Synthetic Way, Syntown',
        county: 'syn-county',
      },
      secondary: { providerId: 'SYN-PRV-269', name: 'Second Synguardian', ssnLast4: '6312' },
    });
    expect(JSON.stringify(info)).not.toContain('SYN0008113');
    expect(info).toMatchObject({ documentsOpen: false, history: [], pending: null });
    const revealed = await api()
      .post(`/api/v1/casework/guardianships/${s['g']}/guardians/secondary/ssn`)
      .set(await cw())
      .expect(201);
    expect(revealed.body.value).toBe('SYN0006312');
    const audit = await tenantQuery(
      t.pool,
      t.agencyId,
      `SELECT count(*)::int AS n FROM audit.audit_event WHERE action = 'casework.gap-guardian-ssn-revealed'`,
    );
    expect(audit[0]!['n']).toBe(1);
  });

  it('needs the secondary guardian answers and the signatures (or signed on paper) before sending', async () => {
    const answers = applicationAnswers(dateAgo);
    // A draft keeps what is given; the full save checks every acknowledgement.
    const version = String((await g()).version);
    await api()
      .put(`/api/v1/casework/guardianships/${s['g']}/application`)
      .set(await cw())
      .set('If-Match', version)
      .send({ answers: { primaryRelationship: 'maternal-uncle' }, draft: true })
      .expect(200);
    // The guardians filled in from the placement stay with the saved application.
    expect((await g()).guardianProviderId).toBe(s['provider']);
    expect((await save({ ...answers, approvedResourceParent: false }, 422)).body.details[0].field).toBe(
      'approvedResourceParent',
    );
    await save({ ...answers, approvedResourceParent: false, approvedKinshipPlacement: true });
    // GAP1-22: no file before the application is sent.
    expect((await uploadRequest(422)).body.message).toBe(
      'Send the application for approval before uploading a file.',
    );
    const fields = (await submit(422)).body.details.map((d: { field: string }) => d.field);
    expect(fields).toEqual([
      'secondaryRelationship',
      'secondarySignedOn',
      'primarySignature',
      'directorSignature',
    ]);
    // D-1: the typed name must be the guardian's as recorded; drawn needs the drawing.
    expect(
      (await signApplication(api, await cw(), s['g']!, 'primary', 'Someone Else').expect(422)).body
        .details[0],
    ).toMatchObject({ field: 'typedName' });
    await signApplication(api, await cw(), s['g']!, 'primary', 'Primary Synguardian').expect(200);
    await signApplication(api, await cw(), s['g']!, 'secondary', 'Second Synguardian', false).expect(200);
    const signed = (await g()).applicationInfo.signatures;
    expect(signed.primary).toMatchObject({
      method: 'drawn',
      dataUrl: expect.stringMatching(/^data:image\/png/),
    });
    expect(signed.secondary).toMatchObject({ method: 'typed', dataUrl: null });
    // Signed on paper: the director's signature is on the paper copy, uploaded after sending.
    await save({
      ...answers,
      secondaryRelationship: 'maternal-aunt',
      secondarySignedOn: dateAgo(35),
      signedOnPaper: true,
    });
    await submit(201);
    const info = (await g()).applicationInfo;
    expect(info).toMatchObject({ documentsOpen: true, pending: { id: expect.any(String) } });
    expect(info.history).toMatchObject([{ status: 'pending', requestedBy: expect.any(String) }]);
    await signApplication(api, await cw(), s['g']!, 'director', 'SYN Director').expect(422);
  });

  it('approves a paper-signed application only with its signed copy; Denied keeps the reason', async () => {
    await uploadRequest(201);
    const refused = await decide(api, as, 'casework.gap-application', 'approve');
    expect(refused.status).toBe(422);
    expect(refused.body.message).toBe('Upload the signed application before it is approved.');
    expect((await decide(api, as, 'casework.gap-application', 'return')).status).toBe(201);
    let info = (await g()).applicationInfo;
    expect(info.history[0]).toMatchObject({ status: 'returned', note: 'Synthetic review note' });
    // The worker signs on screen instead and sends it again; the supervisor approves.
    await save({
      ...applicationAnswers(dateAgo),
      secondaryRelationship: 'maternal-aunt',
      secondarySignedOn: dateAgo(35),
    });
    await signApplication(api, await cw(), s['g']!, 'director', 'SYN Director').expect(200);
    await submit(201);
    expect((await decide(api, as, 'casework.gap-application', 'approve')).status).toBe(201);
    const view = await g();
    info = view.applicationInfo;
    expect(view.documents.application.status).toBe('approved');
    expect(info.history.map((h: { status: string }) => h.status)).toEqual(['approved', 'returned']);
    const steps = (
      await api()
        .get(`/api/v1/casework/guardianships/${s['g']}/steps`)
        .set(await cw())
        .expect(200)
    ).body;
    expect(steps.rail.decisions.map((d: { outcome: string }) => d.outcome)).toEqual(['approved', 'denied']);
    expect(steps.rail.decisions[1]).toMatchObject({ label: 'Application', note: 'Synthetic review note' });
    // GAP2-5: approved is read-only (signatures too).
    await signApplication(api, await cw(), s['g']!, 'director', 'SYN Director').expect(422);
    await save(applicationAnswers(dateAgo), 422);
  });
});
