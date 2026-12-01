import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EDUCATION_DETAILS } from './education-details.js';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 155 (CJAMS person Education tab; video 1 f0094–f0106, video 3 f0086–f0093): the school
 * directory with its address, the required Education Details, no future dates, the Best Interest
 * Determination and Education Alerts rows saved with the record, the Attendance Information
 * history, the quarterly report-card documents and the Accomplishments and Academic Test records.
 * Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
const s3 = process.env['S3_ENDPOINT'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

const DETAILS = {
  ...EDUCATION_DETAILS,
  school: 'SYN Maple Elementary School',
  schoolCode: 'syn-maple-elementary',
};

describe.skipIf(!url)('Person education (CJAMS fidelity, increment 155)', () => {
  let t: T;
  let id = '';
  const as = async (u = 'caseworker') => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const ok = (expected: number) => (r: { status: number; body: unknown }) =>
    expect(r.status, JSON.stringify(r.body)).toBe(expected);
  const base = () => `/api/v1/persons/${id}`;
  const education = async () =>
    (
      await api()
        .get(`${base()}/profile`)
        .set(await as())
        .expect(200)
    ).body.sections.education.items as Record<string, unknown>[];
  const post = async (body: object, expected = 201) =>
    (
      await api()
        .post(`${base()}/sections/education`)
        .set(await as())
        .send(body)
        .expect(ok(expected))
    ).body;
  const put = async (itemId: string, version: number, body: object, expected = 200) =>
    (
      await api()
        .put(`${base()}/sections/education/${itemId}`)
        .set(await as())
        .set('If-Match', String(version))
        .send(body)
        .expect(ok(expected))
    ).body;

  beforeAll(async () => {
    t = (await startTenant(
      {
        caseworker: ROLE_GRANTS['caseworker']!,
        // Documents without person.person.read: the report cards follow the person's rule.
        clerk: [
          ['platform.session.read', 'read'],
          ['documents.document.read', 'read'],
          ['documents.document.upload', 'use'],
          ['documents.category-education.access', 'use'],
        ],
      },
      { caseworker: ['caseworker'], clerk: ['clerk'] },
      {
        productDefaults: true,
        config: {
          S3_ENDPOINT: s3 ?? '',
          S3_BUCKET: process.env['S3_BUCKET'] ?? 'ccwis-documents',
          S3_REGION: 'us-east-1',
          ...(process.env['S3_ACCESS_KEY'] ? { S3_ACCESS_KEY: process.env['S3_ACCESS_KEY'] } : {}),
          ...(process.env['S3_SECRET_KEY'] ? { S3_SECRET_KEY: process.env['S3_SECRET_KEY'] } : {}),
        },
      },
    )) as T;
    id = (
      await api()
        .post('/api/v1/persons')
        .set(await as())
        .send({ givenName: 'SYN Wren', familyName: 'Educationfield', birthDate: '2017-04-04' })
        .expect(201)
    ).body.id as string;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('the school directory lists the synthetic schools with their address and office number', async () => {
    const r = await api()
      .get('/api/v1/person/school-directory')
      .set(await as())
      .expect(200);
    expect(r.body).toHaveLength(4);
    expect(r.body[0]).toMatchObject({
      key: expect.stringMatching(/^syn-/),
      name: expect.stringMatching(/^SYN /),
      state: 'MN',
    });
    expect(r.body.find((s: { key: string }) => s.key === 'syn-maple-elementary')).toMatchObject({
      line1: '101 Synthetic Avenue',
      city: 'Synthville',
      county: 'hennepin',
      postalCode: '55401',
      phone: '(555) 010-0101',
    });
  });

  it('Education Details: the CJAMS required fields, no future dates, codes checked', async () => {
    const missing = await post({ school: 'SYN Maple Elementary School' }, 422);
    const fields = missing.details.map((d: { field: string }) => d.field);
    expect(fields).toEqual(
      expect.arrayContaining([
        'enrolledOn',
        'fromOn',
        'level',
        'currentGrade',
        'enrollment',
        'specialEducation',
      ]),
    );
    expect(missing.details.find((d: { field: string }) => d.field === 'specialEducation').message).toBe(
      'Please select Special Education',
    );
    const future = await post({ ...DETAILS, enrolledOn: '2099-01-01', iepStartOn: '2099-02-01' }, 422);
    expect(future.details).toEqual([
      expect.objectContaining({ field: 'enrolledOn', code: 'FUTURE_DATE' }),
      expect.objectContaining({ field: 'iepStartOn', code: 'FUTURE_DATE' }),
    ]);
    const before = await post({ ...DETAILS, toOn: '2025-08-01' }, 422);
    expect(before.details[0]).toMatchObject({ field: 'toOn', code: 'BEFORE_START' });
    const bad = await post({ ...DETAILS, schoolSetting: 'SYN-not-a-setting' }, 422);
    expect(bad.details[0]).toMatchObject({ field: 'schoolSetting', code: 'UNKNOWN_CODE' });
    expect(await education()).toEqual([]);
  });

  it('saves the record with the directory address; the attendance row is recorded', async () => {
    await post({
      ...DETAILS,
      enrollmentDelay: 'none',
      educationProgram: 'general',
      schoolSetting: 'public',
      transportation: 'school-bus',
      sasid: 'SYN0001',
      contactName: 'SYN Contact',
      officePhone: '(555) 010-0101',
      daysAbsent: 2,
      absenceStatus: 'excused',
      disciplinaryAction: 'none',
      addressLine1: '101 Synthetic Avenue',
      city: 'Synthville',
      state: 'MN',
      county: 'hennepin',
      postalCode: '55401',
    });
    const [row] = await education();
    expect(row).toMatchObject({
      school: 'SYN Maple Elementary School',
      schoolCode: 'syn-maple-elementary',
      enrolledOn: '2025-09-01',
      currentGrade: 'grade-3',
      level: 'grade-2',
      specialEducation: 'no',
      daysAbsent: 2,
      absenceStatus: 'excused',
      county: 'hennepin',
      bestInterest: [],
      alerts: [],
    });
    expect(row!['attendanceHistory']).toEqual([
      expect.objectContaining({
        startOn: '2025-09-01',
        endOn: null,
        exitReason: null,
        updatedByName: expect.any(String),
      }),
    ]);
  });

  it('BID and alert rows are saved with the record (If-Match); a change adds an attendance row', async () => {
    const [row] = await education();
    const itemId = row!['id'] as string;
    const version = row!['version'] as number;
    const bid = {
      placementOn: '2025-08-20',
      placementInfo: 'SYN foster home',
      determination: 'remain',
      meetingOn: '2025-08-25',
    };
    const alert = { actionType: 'attendance', startOn: '2025-10-01' };
    await put(
      itemId,
      version,
      { ...DETAILS, bestInterest: [bid], alerts: [{ ...alert, actionType: 'nope' }] },
      422,
    );
    await put(itemId, version + 1, { ...DETAILS }, 409);
    await put(itemId, version, { ...DETAILS, bestInterest: [bid], alerts: [alert] });
    const [saved] = await education();
    const savedBid = (saved!['bestInterest'] as Record<string, unknown>[])[0]!;
    expect(savedBid).toMatchObject({ ...bid, id: expect.any(String), updatedByName: expect.any(String) });
    expect(saved!['alerts']).toEqual([
      expect.objectContaining({ ...alert, id: expect.any(String), updatedOn: expect.any(String) }),
    ]);
    expect(saved!['attendanceHistory']).toHaveLength(1); // the attendance did not change
    // End the attendance with an exit reason; the unchanged BID row keeps its stamp.
    await put(itemId, saved!['version'] as number, {
      ...DETAILS,
      toOn: '2025-10-15',
      exitReason: 'transferred',
      bestInterest: [{ ...bid, id: savedBid['id'] }],
      alerts: saved!['alerts'],
    });
    const [ended] = await education();
    expect((ended!['bestInterest'] as Record<string, unknown>[])[0]).toEqual(savedBid);
    expect(ended!['attendanceHistory']).toEqual([
      expect.objectContaining({ startOn: '2025-09-01', endOn: null }),
      expect.objectContaining({ startOn: '2025-09-01', endOn: '2025-10-15', exitReason: 'transferred' }),
    ]);
    // An API client that leaves out the grids and the end keeps them; no attendance row is added.
    await put(itemId, ended!['version'] as number, { ...DETAILS, sasid: 'SYN0002' });
    const [kept] = await education();
    expect(kept).toMatchObject({ sasid: 'SYN0002', toOn: '2025-10-15', bestInterest: [savedBid] });
    expect(kept!['alerts']).toHaveLength(1);
    expect(kept!['attendanceHistory']).toHaveLength(2);
  });

  it.skipIf(!s3)('quarterly report cards are documents of the education record', async () => {
    const [row] = await education();
    const ticket = (subjectType: string, subjectId: string, who = 'caseworker') =>
      as(who).then((h) =>
        api().post('/api/v1/documents/upload-requests').set(h).send({
          categoryKey: 'education',
          subjectType,
          subjectId,
          title: 'SYN 1st quarter report card',
          contentType: 'application/pdf',
          sizeBytes: 1024,
        }),
      );
    expect((await ticket('person.education-q1', row!['id'] as string)).status).toBe(201);
    expect((await ticket('person.education-q4', row!['id'] as string)).status).toBe(201);
    // A user without the person read permission is refused; a missing record is not found.
    expect((await ticket('person.education-q2', row!['id'] as string, 'clerk')).status).toBe(403);
    expect((await ticket('person.education-q3', id)).status).toBe(404);
    const list = await api()
      .get(`/api/v1/documents?subjectType=person.education-q1&subjectId=${row!['id']}`)
      .set(await as())
      .expect(200);
    expect(list.body).toHaveLength(1);
  });

  it('Accomplishments and Academic Test Info are configured records', async () => {
    await api()
      .post(`${base()}/records/education-accomplishment`)
      .set(await as())
      .send({ answers: { accomplishment: 'SYN honour roll', achievedOn: '2025-06-01' } })
      .expect(ok(201));
    await api()
      .post(`${base()}/records/education-academic-test`)
      .set(await as())
      .send({ answers: { testName: 'SYN reading test', testedOn: '2025-05-01', score: '88' } })
      .expect(ok(201));
    const r = await api()
      .get(`${base()}/records`)
      .set(await as())
      .expect(200);
    expect(r.body.kinds.map((k: { kind: string }) => k.kind)).toEqual(
      expect.arrayContaining(['education-accomplishment', 'education-academic-test']),
    );
    expect(r.body.items.map((i: { kind: string }) => i.kind)).toEqual([
      'education-accomplishment',
      'education-academic-test',
    ]);
  });
});
