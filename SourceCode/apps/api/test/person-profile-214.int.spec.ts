import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTenant, type SyntheticUser, tenantQuery, type TestTenant } from './support.js';

/**
 * Increment 214 (C-2.1, owner decisions Q8 and Q10): the profile's living arrangement and the SSN
 * verified flag; the Person ID (`person_number_seq`: generated, NOT NULL, unique per agency, shown
 * instead of the text person number, which keeps its meaning); the person photo through the
 * restricted `person-photo` document category, seen and changed only with that category. The upload
 * part needs the dev stack's object store (S3_ENDPOINT). Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
const s3 = process.env['S3_ENDPOINT'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const ADULT = {
  sex: 'f',
  races: ['white'],
  ethnicity: 'unknown',
  maritalStatus: 'single',
  workerSafety: {
    'danger-to-self': { answer: 'no' },
    'mentally-impaired': { answer: 'no' },
    'danger-to-worker': { answer: 'no' },
    'mental-illness-signs': { answer: 'no' },
  },
};
/** A person reader and writer who may file documents, but not in the person-photo category. */
const NO_PHOTO: [string, 'read' | 'use'][] = [
  ['platform.session.read', 'read'],
  ['person.person.read', 'read'],
  ['person.person.use', 'use'],
  ['documents.document.read', 'read'],
  ['documents.document.upload', 'use'],
  ['documents.category-case-records.access', 'use'],
];
// The smallest valid PNG (1x1, synthetic).
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

describe.skipIf(!url)('Person profile shell and identity (increment 214)', () => {
  let t: T;
  let id = '';
  const as = async (u = 'worker') => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const ok = (expected: number) => (r: { status: number; body: unknown }) =>
    expect(r.status, JSON.stringify(r.body)).toBe(expected);
  const profile = async (u = 'worker') =>
    (
      await api()
        .get(`/api/v1/persons/${id}/profile`)
        .set(await as(u))
        .expect(200)
    ).body;
  const save = async (body: object, expected = 200) => {
    const p = await profile();
    return api()
      .put(`/api/v1/persons/${id}/profile`)
      .set(await as())
      .set('If-Match', String(p.version))
      .send({ givenName: p.givenName, familyName: p.familyName, birthDate: p.birthDate, ...ADULT, ...body })
      .expect(ok(expected));
  };
  const create = async (givenName: string, familyName = 'Synprofile') =>
    (
      await api()
        .post('/api/v1/persons')
        .set(await as())
        .send({ givenName, familyName, birthDate: '1990-02-03' })
        .expect(ok(201))
    ).body as { id: string; personNumber: string; personNumberSeq: number };

  beforeAll(async () => {
    t = (await startTenant(
      { caseworker: ROLE_GRANTS['caseworker']!, nophoto: NO_PHOTO },
      { worker: ['caseworker'], other: ['nophoto'] },
      {
        productDefaults: true,
        config: s3
          ? {
              DOCUMENT_SCANNER: 'dev-skip',
              S3_ENDPOINT: s3,
              S3_BUCKET: process.env['S3_BUCKET'] ?? 'ccwis-documents',
              S3_REGION: 'us-east-1',
              ...(process.env['S3_ACCESS_KEY'] ? { S3_ACCESS_KEY: process.env['S3_ACCESS_KEY'] } : {}),
              ...(process.env['S3_SECRET_KEY'] ? { S3_SECRET_KEY: process.env['S3_SECRET_KEY'] } : {}),
            }
          : {},
      },
    )) as T;
    id = (await create('SYN Rowan')).id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('Person ID: every person gets a generated, unique number; the text person number is unchanged', async () => {
    const a = await create('SYN Avery', 'Synseqone');
    const b = await create('SYN Blake', 'Synseqtwo');
    expect(a.personNumber).toMatch(/^P-\d{2}-\d{5}$/);
    expect(Number.isInteger(a.personNumberSeq)).toBe(true);
    expect(b.personNumberSeq).toBeGreaterThan(a.personNumberSeq);
    const p = await profile();
    expect(p.personNumberSeq).toEqual(expect.any(Number));
    expect(p.personNumber).toMatch(/^P-/);
    // Search results carry it too.
    const found = await api()
      .get('/api/v1/persons/search?givenName=SYN%20Avery&familyName=Synseqone')
      .set(await as())
      .expect(200);
    expect(found.body.map((m: { personNumberSeq: number }) => m.personNumberSeq)).toContain(
      a.personNumberSeq,
    );
    // NOT NULL, unique per agency: an explicit duplicate in the same agency is refused.
    const rows = await tenantQuery<{ n: string; d: string; nulls: string }>(
      t.pool,
      t.agencyId,
      `SELECT count(*) AS n, count(DISTINCT person_number_seq) AS d,
              count(*) FILTER (WHERE person_number_seq IS NULL) AS nulls FROM person.person`,
    );
    expect(rows[0]).toMatchObject({ nulls: '0' });
    expect(rows[0]!.n).toBe(rows[0]!.d);
    const c = await t.pool.connect();
    try {
      await c.query('BEGIN');
      await c.query('SET LOCAL ROLE ccwis_app');
      await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [t.agencyId]);
      await expect(
        c.query(`UPDATE person.person SET person_number_seq = $1 WHERE id = $2`, [a.personNumberSeq, b.id]),
      ).rejects.toThrow(/person_number_seq_uq/);
    } finally {
      await c.query('ROLLBACK');
      c.release();
    }
  });

  it('Person ID backfill: the column is an identity and every person in every agency has one', async () => {
    const [col] = (
      await t.pool.query<{ is_identity: string; is_nullable: string }>(
        `SELECT is_identity, is_nullable FROM information_schema.columns
          WHERE table_schema = 'person' AND table_name = 'person' AND column_name = 'person_number_seq'`,
      )
    ).rows;
    expect(col).toEqual({ is_identity: 'YES', is_nullable: 'NO' });
    const [dupes] = (
      await t.pool.query<{ n: string }>(
        `SELECT count(*) AS n FROM (SELECT agency_id, person_number_seq FROM person.person
          GROUP BY 1, 2 HAVING count(*) > 1) d`,
      )
    ).rows;
    expect(dupes?.n).toBe('0');
    const [seq] = (
      await t.pool.query<{ ahead: boolean }>(
        `SELECT (SELECT last_value FROM person.person_person_number_seq_seq) >=
                (SELECT max(person_number_seq) FROM person.person) AS ahead`,
      )
    ).rows;
    expect(seq?.ahead).toBe(true);
  });

  it('C-2.1: the current living arrangement and its description are saved with the profile', async () => {
    await save({ livingArrangement: 'college', livingArrangementDescription: 'SYN dormitory' });
    const p = await profile();
    expect(p).toMatchObject({ livingArrangement: 'college', livingArrangementDescription: 'SYN dormitory' });
    const bad = (await save({ livingArrangement: 'SYN-not-a-place' }, 422)).body;
    expect(bad.details[0]).toMatchObject({ field: 'livingArrangement', code: 'UNKNOWN_CODE' });
    // An older client that does not send them keeps the stored values.
    await save({});
    expect((await profile()).livingArrangement).toBe('college');
    const audit = await tenantQuery<{ after: Record<string, unknown> }>(
      t.pool,
      t.agencyId,
      `SELECT after FROM audit.row_change WHERE table_name = 'person.person' AND row_id = $1
        AND after ->> 'living_arrangement' = 'college'`,
      [id],
    );
    expect(audit).toHaveLength(1);
  });

  it('C-2.1: an identifier records whether the number was verified', async () => {
    await api()
      .post(`/api/v1/persons/${id}/sections/identifiers`)
      .set(await as())
      .send({ type: 'ssn', value: 'SYN-000-00-0214', verified: true })
      .expect(ok(201));
    const item = (await profile()).sections.identifiers.items[0];
    expect(item).toMatchObject({ type: 'ssn', verified: true });
    expect(item.value).not.toContain('0214-');
  });

  it('Q10: only the person-photo category may set a photo; the document must be this person’s photo', async () => {
    const p = await profile();
    expect(p.photoDocumentId).toBeNull();
    await api()
      .put(`/api/v1/persons/${id}/photo`)
      .set(await as('other'))
      .set('If-Match', String(p.version))
      .send({ documentId: '01900000-0000-7000-8000-000000000214' })
      .expect(ok(403));
    await api()
      .delete(`/api/v1/persons/${id}/photo`)
      .set(await as('other'))
      .set('If-Match', String(p.version))
      .expect(ok(403));
    await api()
      .put(`/api/v1/persons/${id}/photo`)
      .set(await as())
      .set('If-Match', String(p.version))
      .send({ documentId: '01900000-0000-7000-8000-000000000214' })
      .expect(ok(404));
  });

  it.skipIf(!s3)(
    'Q10: upload, set, see, replace and remove the photo; others do not see it',
    async () => {
      const upload = async (categoryKey: string) => {
        const ticket = (
          await api()
            .post('/api/v1/documents/upload-requests')
            .set(await as())
            .send({
              categoryKey,
              subjectType: 'person.person',
              subjectId: id,
              title: 'SYN photo',
              contentType: 'image/png',
              sizeBytes: PNG.length,
            })
            .expect(ok(201))
        ).body;
        const put = await fetch(ticket.uploadUrl, {
          method: 'PUT',
          headers: { 'content-type': 'image/png' },
          body: PNG,
        });
        expect(put.ok).toBe(true);
        await api()
          .post(`/api/v1/documents/${ticket.document.id}/complete`)
          .set(await as())
          .expect(ok(201));
        return ticket.document.id as string;
      };
      // The version is read before the request is built (one request at a time on the test server).
      const set = async (documentId: string, expected = 200) => {
        const version = String((await profile()).version);
        const auth = await as();
        return api()
          .put(`/api/v1/persons/${id}/photo`)
          .set(auth)
          .set('If-Match', version)
          .send({ documentId })
          .expect(ok(expected));
      };

      // A case record about the person is not a photo.
      const letter = await upload('case-records');
      expect((await set(letter, 422)).body.details[0]).toMatchObject({ code: 'NOT_A_PHOTO' });
      const first = await upload('person-photo');
      await set(first);
      expect((await profile()).photoDocumentId).toBe(first);
      // A reader without the category gets no photo id, and cannot download the file.
      expect((await profile('other')).photoDocumentId).toBeNull();
      await api()
        .get(`/api/v1/documents/${first}/download`)
        .set(await as('other'))
        .expect(ok(403));
      await api()
        .get(`/api/v1/documents/${first}/download`)
        .set(await as())
        .expect(ok(200));
      // A stale version is refused.
      await api()
        .put(`/api/v1/persons/${id}/photo`)
        .set(await as())
        .set('If-Match', '0')
        .send({ documentId: first })
        .expect(ok(409));
      const second = await upload('person-photo');
      await set(second);
      expect((await profile()).photoDocumentId).toBe(second);
      const version = String((await profile()).version);
      await api()
        .delete(`/api/v1/persons/${id}/photo`)
        .set(await as())
        .set('If-Match', version)
        .expect(ok(200));
      expect((await profile()).photoDocumentId).toBeNull();
      const audit = await tenantQuery<{ action: string }>(
        t.pool,
        t.agencyId,
        `SELECT action FROM audit.audit_event WHERE entity_id = $1 AND action LIKE 'person.photo-%' ORDER BY seq`,
        [id],
      );
      expect(audit.map((a) => a.action)).toEqual([
        'person.photo-set',
        'person.photo-set',
        'person.photo-removed',
      ]);
    },
    180_000,
  );
});
