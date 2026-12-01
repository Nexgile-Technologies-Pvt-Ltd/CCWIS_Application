import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { screenedInNeglectReport } from './removal-flow.js';
import { noteFields, startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 150 (CJAMS contact notes, v1 f0132–f0144, v3 f0096–f0097): on the CPS case and the
 * service case, the required fields (`contacts.required-fields`), the rich-text note (structure
 * only, its plain text kept as the narrative), travel duration, other persons, source and contact
 * ID; the autosave PUT with the note's version (If-Match); pin; per-note history; documents on a
 * note follow the case's read rule. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
const s3 = process.env['S3_ENDPOINT'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

const RICH = {
  blocks: [
    { type: 'h', lines: [[{ text: 'SYN visit' }]] },
    { type: 'p', align: 'center', lines: [[{ text: 'SYN: ', b: true }, { text: 'met the child at home.' }]] },
    { type: 'ul', lines: [[{ text: 'school', i: true }], [{ text: 'meals', u: true, s: true }]] },
  ],
};
const PLAIN = 'SYN visit\nSYN: met the child at home.\n- school\n- meals';

describe.skipIf(!url)('Contact notes on CPS and service cases (increment 150)', () => {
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
  const inv = () => `/api/v1/investigation/cases/${s['investigation']}`;
  const svc = () => `/api/v1/casework/cases/${s['case']}`;
  const cpsCase = async () =>
    (
      await api()
        .get(inv())
        .set(await as('caseworker'))
        .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(200))
    ).body;
  const svcNotes = async () =>
    (
      await api()
        .get(`${svc()}/contacts`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
  const cpsNote = (subjects: string[]) => {
    const at = new Date().toISOString();
    return {
      type: 'face-to-face',
      purposes: ['assessment', 'case-consultation'],
      participantPersonIds: [s['parent']],
      ...noteFields(at, subjects),
      locationCode: 'incident-location',
      travelMinutes: 45,
      otherPersons: [{ name: 'SYN Neighbour', role: 'Neighbour' }],
      narrative: 'ignored when notes are sent',
      notes: RICH,
    };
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
        otherWorker: ['caseworker'],
        director: ['director'],
      },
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
    const opened = await screenedInNeglectReport(api, as, t.users['caseworker']!.id);
    s['child'] = opened.child;
    s['parent'] = opened.parent;
    s['investigation'] = opened.investigationId;
    await api()
      .post(`${inv()}/transitions/accept`)
      .set(await as('caseworker'))
      .expect(201);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('CPS: the CJAMS required fields, rich notes, travel, other person, source and contact ID', async () => {
    const bare = await api()
      .post(`${inv()}/contacts`)
      .set(await as('caseworker'))
      .send({
        type: 'phone',
        occurredAt: new Date(Date.now() - 60_000).toISOString(),
        participantPersonIds: [s['parent']],
        narrative: 'SYN: phone call.',
      })
      .expect(422);
    expect(bare.body.details.map((d: { field: string }) => d.field).sort()).toEqual(
      ['completed', 'direction', 'endedAt', 'locationCode', 'purposes', 'subjectPersonIds'].sort(),
    );
    // Only the note's structure is stored: an unknown attribute on a span is refused.
    const bad = cpsNote([s['child']!]);
    await api()
      .post(`${inv()}/contacts`)
      .set(await as('caseworker'))
      .send({ ...bad, notes: { blocks: [{ type: 'p', lines: [[{ text: 'x', onclick: 'y' }]] }] } })
      .expect(422);
    const created = await api()
      .post(`${inv()}/contacts`)
      .set(await as('caseworker'))
      .send(cpsNote([s['child']!]))
      .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(201));
    s['cpsNote'] = created.body.contactId;
    expect(created.body).toMatchObject({ id: s['investigation'], version: 0 });
    const view = await cpsCase();
    expect(view.contactSettings).toMatchObject({ autosaveSeconds: 30, pageSize: 10 });
    expect(view.contactSettings.required).toEqual(
      expect.arrayContaining(['location', 'end-time', 'subjects']),
    );
    const note = view.contactNotes.find((n: { id: string }) => n.id === s['cpsNote']);
    expect(note).toMatchObject({
      contactId: expect.stringMatching(/^CN-\d{2}-\d{5}$/),
      source: 'cps',
      purposes: ['assessment', 'case-consultation'],
      locationCode: 'incident-location',
      narrative: PLAIN,
      notes: RICH,
      travelMinutes: 45,
      otherPersons: [{ name: 'SYN Neighbour', role: 'Neighbour' }],
      pinned: false,
      editable: true,
      version: 0,
    });
    expect(note.author.name).toBeTruthy();
    // The older list keeps the row (face-to-face rules and the checklist read it).
    expect(view.contacts.some((c: { id: string }) => c.id === s['cpsNote'])).toBe(true);
  });

  it('CPS: the autosave PUT needs the note version; the case version does not move; pin; history', async () => {
    const path = `${inv()}/contacts/${s['cpsNote']}`;
    const caseVersion = (await cpsCase()).version;
    const body = { ...cpsNote([s['child']!, s['parent']!]), travelMinutes: 50 };
    await api()
      .put(path)
      .set(await as('caseworker'))
      .send(body)
      .expect(422);
    await api()
      .put(path)
      .set({ ...(await as('caseworker')), 'If-Match': '7' })
      .send(body)
      .expect(409);
    await api()
      .put(path)
      .set({ ...(await as('otherWorker')), 'If-Match': '0' })
      .send(body)
      .expect(403);
    const saved = await api()
      .put(path)
      .set({ ...(await as('caseworker')), 'If-Match': '0' })
      .send(body)
      .expect(200);
    expect(saved.body).toMatchObject({ id: s['cpsNote'], version: 1 });
    await api()
      .post(`${path}/pin`)
      .set(await as('caseworker'))
      .send({ pinned: true })
      .expect(201);
    const view = await cpsCase();
    expect(view.version).toBe(caseVersion);
    expect(view.contactNotes.find((n: { id: string }) => n.id === s['cpsNote'])).toMatchObject({
      travelMinutes: 50,
      subjectPersonIds: [s['child'], s['parent']],
      pinned: true,
      version: 1,
    });
    const history = (
      await api()
        .get(`${path}/history`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    expect(history.map((h: { event: string }) => h.event)).toEqual(['created', 'changed', 'pinned']);
    expect(history[1].fields).toEqual(
      expect.arrayContaining(['Travel duration', 'Who is the subject of the contact']),
    );
    await api()
      .get(`${path}/history`)
      .set(await as('otherWorker'))
      .expect(403);
    // After the edit window the note is not changed; an addendum is added instead.
    await t.pool.query(
      `UPDATE investigation.contact SET editable_until = now() - interval '1 minute' WHERE id = $1`,
      [s['cpsNote']],
    );
    const late = await api()
      .put(path)
      .set({ ...(await as('caseworker')), 'If-Match': '1' })
      .send(body)
      .expect(422);
    expect(late.body.details[0]).toMatchObject({ code: 'NOT_EDITABLE' });
  });

  it.skipIf(!s3)("a note's documents follow its case's read rule", async () => {
    const ticket = async (user: string) =>
      api()
        .post('/api/v1/documents/upload-requests')
        .set(await as(user))
        .send({
          categoryKey: 'case-records',
          subjectType: 'investigation.contact',
          subjectId: s['cpsNote'],
          title: 'SYN note attachment',
          contentType: 'application/pdf',
          sizeBytes: 1024,
        });
    const mine = await ticket('caseworker');
    expect(mine.status, JSON.stringify(mine.body)).toBe(201);
    expect((await ticket('otherWorker')).status).toBe(403);
    await api()
      .get(`/api/v1/documents?subjectType=investigation.contact&subjectId=${s['cpsNote']}`)
      .set(await as('caseworker'))
      .expect(200);
  });

  it('service case: the same note, with settings on the list, autosave PUT, pin and history', async () => {
    await api()
      .post(`${inv()}/requests`)
      .set(await as('caseworker'))
      .send({ kind: 'service-connection', note: 'SYN: services needed' })
      .expect(201);
    await approve('investigation.case-request');
    s['case'] = (await cpsCase()).connectedServiceCase.id;
    await api()
      .post(`${svc()}/transitions/assign`)
      .set(await as('supervisor'))
      .send({ workerId: t.users['caseworker']!.id })
      .expect(201);
    const at = new Date().toISOString();
    const note = {
      type: 'face-to-face',
      purposes: ['case-closure'],
      participantPersonIds: [s['child']],
      ...noteFields(at, [s['child']!]),
      locationCode: 'provider-location',
      otherPersons: [{ name: 'SYN Provider staff' }],
      narrative: 'x',
      notes: RICH,
    };
    const { locationCode: _omit, ...noLocation } = note;
    await api()
      .post(`${svc()}/contacts`)
      .set(await as('caseworker'))
      .send(noLocation)
      .expect(422);
    const created = await api()
      .post(`${svc()}/contacts`)
      .set(await as('caseworker'))
      .send(note)
      .expect(201);
    const id = created.body.id as string;
    let list = await svcNotes();
    expect(list.settings.required).toContain('outcome');
    expect(list.contacts.find((c: { id: string }) => c.id === id)).toMatchObject({
      contactId: expect.stringMatching(/^CN-\d{2}-\d{5}$/),
      source: 'service-case',
      purpose: 'case-closure',
      narrative: PLAIN,
      otherPersons: [{ name: 'SYN Provider staff' }],
      version: 0,
    });
    await api()
      .put(`${svc()}/contacts/${id}`)
      .set(await as('caseworker'))
      .send(note)
      .expect(422);
    await api()
      .put(`${svc()}/contacts/${id}`)
      .set({ ...(await as('caseworker')), 'If-Match': '0' })
      .send({ ...note, completed: false })
      .expect(200);
    await api()
      .post(`${svc()}/contacts/${id}/pin`)
      .set(await as('caseworker'))
      .send({ pinned: true })
      .expect(201);
    list = await svcNotes();
    expect(list.contacts.find((c: { id: string }) => c.id === id)).toMatchObject({
      completed: false,
      pinned: true,
      version: 1,
    });
    const history = (
      await api()
        .get(`${svc()}/contacts/${id}/history`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    expect(history.map((h: { event: string }) => h.event)).toEqual(['created', 'changed', 'pinned']);
    expect(history[1].fields).toEqual(['Attempted or completed']);
    if (s3) {
      const r = await api()
        .post('/api/v1/documents/upload-requests')
        .set(await as('otherWorker'))
        .send({
          categoryKey: 'case-records',
          subjectType: 'casework.contact',
          subjectId: id,
          title: 'SYN note attachment',
          contentType: 'application/pdf',
          sizeBytes: 1024,
        });
      expect(r.status).toBe(403);
    }
  });
});
