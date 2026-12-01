import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTenant, type SyntheticUser, tenantQuery, type TestTenant } from './support.js';

/**
 * Video 10 validation (increments 216–218; spec C-2.5, part B §B9): the Health sub-sections are
 * health records with `details.<kind>`, checked against the `@ccwis/contracts` definitions
 * (required and conditional answers, code tables, no future dates unless allowed, uploads), with a
 * description built from the grid values. Medications have refill, change and an audit log. Only
 * staff with `person.sensitive.read` read or write them, and the audit never holds their content.
 * Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');
/** The consent upload needs the dev stack's object store (as documents-pipeline.int.spec.ts). */
const s3 = process.env['S3_ENDPOINT'];
const s3Config = {
  DOCUMENT_SCANNER: 'dev-skip',
  S3_ENDPOINT: s3 ?? '',
  S3_BUCKET: process.env['S3_BUCKET'] ?? 'ccwis-documents',
  S3_REGION: 'us-east-1',
  ...(process.env['S3_ACCESS_KEY'] ? { S3_ACCESS_KEY: process.env['S3_ACCESS_KEY'] } : {}),
  ...(process.env['S3_SECRET_KEY'] ? { S3_SECRET_KEY: process.env['S3_SECRET_KEY'] } : {}),
};

type T = TestTenant & { users: Record<string, SyntheticUser> };
type Item = Record<string, unknown> & { id: string; version: number };

describe.skipIf(!url)('Health sub-sections (video 10, increments 216–218)', () => {
  let t: T;
  let id = '';
  const as = async (u = 'worker') => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const ok = (expected: number) => (r: { status: number; body: unknown }) =>
    expect(r.status, JSON.stringify(r.body)).toBe(expected);
  const base = () => `/api/v1/persons/${id}`;
  const health = async () =>
    (
      await api()
        .get(`${base()}/profile`)
        .set(await as())
        .expect(200)
    ).body.sections.health as { restricted: boolean; items: Item[] };
  const add = async (body: object, expected = 201, u = 'worker') =>
    (
      await api()
        .post(`${base()}/sections/health`)
        .set(await as(u))
        .send(body)
        .expect(ok(expected))
    ).body;
  const find = async (itemId: string) => (await health()).items.find((i) => i.id === itemId)!;

  beforeAll(async () => {
    t = (await startTenant(
      {
        caseworker: ROLE_GRANTS['caseworker']!,
        nosensitive: ROLE_GRANTS['caseworker']!.filter(([key]) => key !== 'person.sensitive.read'),
      },
      { worker: ['caseworker'], other: ['nosensitive'] },
      { productDefaults: true, ...(s3 ? { config: s3Config } : {}) },
    )) as T;
    id = (
      await api()
        .post('/api/v1/persons')
        .set(await as())
        .send({ givenName: 'SYN Wren', familyName: 'Synhealth', birthDate: '2023-02-02' })
        .expect(ok(201))
    ).body.id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('adds an examination: columns and details stored, description from the grid values', async () => {
    const { id: itemId } = await add({
      type: 'assessment',
      fromOn: '2026-10-01',
      provider: 'SYN Pediatric Clinic',
      details: {
        examination: {
          natureOfExam: 'dental',
          nextAppointmentOn: '2099-04-01',
          comments: 'SYN: no cavities',
        },
      },
    });
    const item = await find(itemId);
    expect(item).toMatchObject({
      type: 'assessment',
      fromOn: '2026-10-01',
      provider: 'SYN Pediatric Clinic',
      details: { examination: { natureOfExam: 'dental', nextAppointmentOn: '2099-04-01' } },
    });
    expect(item['description']).toBe(
      'Examination: Dental exam · 2026-10-01 · 2099-04-01 · SYN Pediatric Clinic',
    );
    const audit = await tenantQuery<{ after: unknown }>(
      t.pool,
      t.agencyId,
      `SELECT after FROM audit.audit_event WHERE action = 'person.health-added' AND entity_id = $1`,
      [id],
    );
    expect(JSON.stringify(audit)).not.toContain('SYN Pediatric Clinic');
  });

  it('refuses missing required answers, unknown codes, future dates and two kinds at once', async () => {
    const r1 = await add({ type: 'assessment', details: { examination: { natureOfExam: 'dental' } } }, 422);
    expect(JSON.stringify(r1)).toContain('details.examination.appointmentOn');
    expect(JSON.stringify(r1)).toContain('details.examination.providerInfo');
    const r2 = await add(
      {
        type: 'feeding',
        fromOn: '2026-10-01',
        details: { feeding: { infoProvidedBy: 'SYN', dietType: 'nope' } },
      },
      422,
    );
    expect(JSON.stringify(r2)).toContain('details.feeding.dietType');
    const r3 = await add(
      { type: 'sleeping', fromOn: '2099-01-01', details: { sleeping: { napTimes: '10:00' } } },
      422,
    );
    expect(JSON.stringify(r3)).toContain('IN_FUTURE');
    const r4 = await add(
      {
        type: 'feeding',
        fromOn: '2026-10-01',
        details: { feeding: { infoProvidedBy: 'SYN', dietType: 'formula' }, sleeping: { napTimes: '10:00' } },
      },
      422,
    );
    expect(JSON.stringify(r4)).toContain('ONE_KIND');
    // Unknown fields are refused by the strict body.
    await add({ type: 'feeding', details: { feeding: { shoeSize: 3 } } }, 422);
  });

  it('conditional answers: hidden ones are dropped; reproductive health is a pregnancy when pregnant', async () => {
    const { id: fam } = await add({
      type: 'family-history',
      details: {
        familyHistory: { memberName: 'SYN Aunt', healthProblem: 'Diabetes', deceased: 'no', deathCause: 'x' },
      },
    });
    expect((await find(fam))['details']).toEqual({
      familyHistory: { memberName: 'SYN Aunt', healthProblem: 'Diabetes', deceased: 'no' },
    });
    const { id: rep } = await add({
      type: 'reproductive-health',
      fromOn: '2026-10-02',
      details: { reproductive: { currentlyPregnant: 'yes', dueOn: '2099-03-01' } },
    });
    expect((await find(rep))['type']).toBe('pregnancy');
  });

  it('psychotropic medication needs the consent: who, when and an uploaded medical document', async () => {
    const med = {
      type: 'medication',
      fromOn: '2026-10-01',
      psychotropic: true,
      details: {
        medication: {
          medicationName: 'SYN-med A',
          dosage: '5 mg',
          frequency: 'once-daily',
          prescribedOn: '2026-09-30',
        },
      },
    };
    const r = await add(med, 422);
    for (const f of ['consentBy', 'consentOn', 'consentDocumentId'])
      expect(JSON.stringify(r)).toContain(`details.medication.${f}`);
    const r2 = await add(
      {
        ...med,
        details: {
          medication: {
            ...med.details.medication,
            consentBy: 'parent',
            consentOn: '2026-09-30',
            consentDocumentId: '00000000-0000-4000-8000-000000000000',
          },
        },
      },
      422,
    );
    expect(JSON.stringify(r2)).toContain('NOT_A_HEALTH_DOCUMENT');
  });

  it.skipIf(!s3)(
    'a psychotropic medication is saved once the consent is uploaded and completed',
    async () => {
      const med = {
        type: 'medication',
        fromOn: '2026-10-01',
        psychotropic: true,
        details: {
          medication: {
            medicationName: 'SYN-med A',
            dosage: '5 mg',
            frequency: 'once-daily',
            prescribedOn: '2026-09-30',
          },
        },
      };
      // The consent uploaded as a medical document about this person, then completed.
      const file = Buffer.from('%PDF-1.4\nSYN synthetic psychotropic consent\n%%EOF\n');
      const ticket = (
        await api()
          .post('/api/v1/documents/upload-requests')
          .set(await as())
          .send({
            categoryKey: 'medical',
            subjectType: 'person.person',
            subjectId: id,
            title: 'SYN consent',
            contentType: 'application/pdf',
            sizeBytes: file.length,
          })
          .expect(ok(201))
      ).body;
      const put = await fetch(ticket.uploadUrl, {
        method: 'PUT',
        headers: { 'content-type': 'application/pdf' },
        body: file,
      });
      expect(put.ok).toBe(true);
      const consent = {
        ...med,
        details: {
          medication: {
            ...med.details.medication,
            consentBy: 'parent',
            consentOn: '2026-09-30',
            consentDocumentId: ticket.document.id,
          },
        },
      };
      // Not finished yet: refused.
      expect(JSON.stringify(await add(consent, 422))).toContain('NOT_COMPLETED');
      await api()
        .post(`/api/v1/documents/${ticket.document.id}/complete`)
        .set(await as())
        .expect(ok(201));
      const { id: medId } = await add(consent);
      const item = await find(medId);
      expect(item).toMatchObject({ psychotropic: true, details: { medication: { consentBy: 'parent' } } });
      expect(
        (item['details'] as { medication: Record<string, unknown> }).medication['consentDocumentId'],
      ).toBe(ticket.document.id);
    },
  );

  it('the refill and change history is written only by the refill and change actions', async () => {
    const { id: medId } = await add({
      type: 'medication',
      fromOn: '2026-10-01',
      details: {
        medication: {
          medicationName: 'SYN-med D',
          dosage: '1 mg',
          frequency: 'once-daily',
          prescribedOn: '2026-09-30',
          refills: [{ refilledOn: '2026-10-02' }],
          changedFromId: '00000000-0000-4000-8000-000000000001',
        },
      },
    });
    const stored = (await find(medId))['details'] as { medication: Record<string, unknown> };
    expect(stored.medication['refills']).toBeUndefined();
    expect(stored.medication['changedFromId']).toBeUndefined();
  });

  it('medication refill, change and audit log', async () => {
    const { id: medId } = await add({
      type: 'medication',
      fromOn: '2026-10-01',
      details: {
        medication: {
          medicationName: 'SYN-med B',
          dosage: '10 mg',
          frequency: 'twice-daily',
          prescribedOn: '2026-09-30',
        },
      },
    });
    let item = await find(medId);
    await api()
      .post(`${base()}/health/medications/${medId}/refill`)
      .set(await as())
      .set('If-Match', String(item.version))
      .send({ refilledOn: '2026-10-20', quantity: 30, pharmacy: 'SYN Pharmacy' })
      .expect(ok(201));
    item = await find(medId);
    expect((item['details'] as { medication: { refills: unknown[] } }).medication.refills).toEqual([
      { refilledOn: '2026-10-20', quantity: 30, pharmacy: 'SYN Pharmacy' },
    ]);
    // An edit through the form keeps the refills.
    await api()
      .put(`${base()}/sections/health/${medId}`)
      .set(await as())
      .set('If-Match', String(item.version))
      .send({
        type: 'medication',
        fromOn: '2026-10-01',
        details: {
          medication: {
            medicationName: 'SYN-med B',
            dosage: '15 mg',
            frequency: 'twice-daily',
            prescribedOn: '2026-09-30',
          },
        },
      })
      .expect(ok(200));
    item = await find(medId);
    expect(
      (item['details'] as { medication: { refills: unknown[]; dosage: string } }).medication,
    ).toMatchObject({
      dosage: '15 mg',
      refills: [{ refilledOn: '2026-10-20' }],
    });
    // A stale version is refused.
    await api()
      .post(`${base()}/health/medications/${medId}/refill`)
      .set(await as())
      .set('If-Match', '1')
      .send({ refilledOn: '2026-10-21' })
      .expect(ok(409));
    const changed = await api()
      .post(`${base()}/health/medications/${medId}/change`)
      .set(await as())
      .set('If-Match', String(item.version))
      .send({
        changedOn: '2026-10-25',
        stopReason: 'changed',
        medication: {
          type: 'medication',
          fromOn: '2026-10-25',
          details: {
            medication: {
              medicationName: 'SYN-med C',
              dosage: '5 mg',
              frequency: 'once-daily',
              prescribedOn: '2026-10-25',
            },
          },
        },
      })
      .expect(ok(201));
    const old = await find(medId);
    const next = await find(changed.body.id);
    expect(old['toOn']).toBe('2026-10-25');
    expect((old['details'] as { medication: Record<string, unknown> }).medication).toMatchObject({
      stopReason: 'changed',
      changedToId: changed.body.id,
    });
    expect((next['details'] as { medication: Record<string, unknown> }).medication).toMatchObject({
      medicationName: 'SYN-med C',
      changedFromId: medId,
    });
    const log = await api()
      .get(`${base()}/health/medications/${medId}/audit-log`)
      .set(await as())
      .expect(ok(200));
    expect(log.body.length).toBeGreaterThanOrEqual(4);
    expect(JSON.stringify(log.body)).toContain('Dosage');
    // Without the sensitive permission: no audit log, no writes.
    await api()
      .get(`${base()}/health/medications/${medId}/audit-log`)
      .set(await as('other'))
      .expect(ok(404));
    await add(
      { type: 'feeding', details: { feeding: { infoProvidedBy: 'SYN', dietType: 'formula' } } },
      403,
      'other',
    );
  });
});
