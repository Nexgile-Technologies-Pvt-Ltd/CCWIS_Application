import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { screenedInNeglectReport } from './removal-flow.js';
import { noteFields, startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 18 (data model §2 `contact`; title IV-B §424(e) monthly caseworker visits): contacts on
 * a service case, the author's edit window and addenda after it, and the monthly visit check for a
 * child in care, where only the contact types in `casework.contact-visit` count. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('Service case contacts and monthly caseworker visits', () => {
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
  const contacts = async () =>
    (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}/contacts`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
  const record = async (body: Record<string, unknown>, status: number) =>
    api()
      .post(`/api/v1/casework/cases/${s['case']}/contacts`)
      .set(await as('caseworker'))
      .send({
        type: 'phone',
        purpose: 'case-management',
        participantPersonIds: [s['child']],
        ...noteFields(new Date(Date.now() - 60_000).toISOString(), [s['child']!]),
        narrative: 'SYN: spoke with the family about the week ahead.',
        ...body,
      })
      .expect(status);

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
    // Increment 127: one open request of a kind per case (a double submit queued two approvals).
    await api()
      .post(`${inv}/requests`)
      .set(await as('caseworker'))
      .send({ kind: 'service-connection', note: 'SYN: removal expected' })
      .expect(422);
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

  it('records a contact with case members, purpose and type from code tables, never in the future', async () => {
    await record({ purpose: 'not-a-purpose' }, 422);
    await record({ occurredAt: new Date(Date.now() + 3_600_000).toISOString() }, 422);
    await record({ participantPersonIds: ['0199c000-0000-7000-8000-000000000999'] }, 422);
    await record({}, 201);
    const body = await contacts();
    expect(body.contacts).toHaveLength(1);
    expect(body.contacts[0]).toMatchObject({ type: 'phone', purpose: 'case-management', editable: true });
    expect(body.visits).toEqual([]);
  });

  it('a child in care needs a face-to-face visit each month; a phone call does not count', async () => {
    const removal = (
      await api()
        .post(`/api/v1/casework/cases/${s['case']}/removals`)
        .set(await as('caseworker'))
        .send({
          childPersonId: s['child'],
          removedAt: new Date(Date.now() - 86_400_000).toISOString(),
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
      .post(`/api/v1/casework/removals/${removal}/transitions/submit`)
      .set(await as('caseworker'))
      .expect(201);
    await approve('casework.removal');
    let body = await contacts();
    expect(body.visits).toHaveLength(1);
    expect(body.visits[0]).toMatchObject({
      personId: s['child'],
      visitedThisMonth: false,
      lastVisitAt: null,
    });
    // Increment 122: the CJAMS contact note; an attempted contact is not a visit.
    const startedAt = Date.now() - 3_600_000;
    await record(
      {
        type: 'face-to-face',
        purpose: undefined,
        purposes: ['caseworker-visit', 'case-management'],
        occurredAt: new Date(startedAt).toISOString(),
        endedAt: new Date(startedAt + 1_800_000).toISOString(),
        locationCode: 'relative-home',
        direction: 'initiated',
        completed: false,
        subjectPersonIds: [s['child']],
        narrative: 'SYN: nobody answered at the kinship home.',
      },
      201,
    );
    body = await contacts();
    expect(body.visits[0]).toMatchObject({ visitedThisMonth: false });
    expect(
      body.contacts.find((c: { narrative: string }) => c.narrative.includes('nobody answered')),
    ).toMatchObject({
      purposes: ['caseworker-visit', 'case-management'],
      locationCode: 'relative-home',
      direction: 'initiated',
      completed: false,
      subjectPersonIds: [s['child']],
    });
    await record({ purpose: undefined, purposes: [] }, 422);
    await record({ purposes: ['not-a-purpose'] }, 422);
    await record({ locationCode: 'not-a-place' }, 422);
    await record({ endedAt: new Date(Date.now() - 86_400_000).toISOString() }, 422);
    await record({ subjectPersonIds: ['0199c000-0000-7000-8000-000000000999'] }, 422);
    await record(
      {
        type: 'face-to-face',
        purpose: 'caseworker-visit',
        childSeenAlone: true,
        inResidence: true,
        location: 'SYN kinship home',
        narrative: 'SYN: the child showed their room and talked about school.',
      },
      201,
    );
    body = await contacts();
    expect(body.visits[0]).toMatchObject({ visitedThisMonth: true, inResidenceThisMonth: true });
    expect(body.contacts[0]).toMatchObject({ type: 'face-to-face', childSeenAlone: true });
  });

  it('the author corrects within the window; after it, a correction is an addendum', async () => {
    const [latest] = (await contacts()).contacts;
    const revise = async (narrative: string) =>
      (
        await api()
          .post(`/api/v1/casework/cases/${s['case']}/contacts/${latest.id}/revise`)
          .set(await as('caseworker'))
          .send({ narrative })
          .expect(201)
      ).body;
    expect(await revise('SYN: the child showed their room and talked about the new school.')).toEqual({
      mode: 'edited',
    });
    await t.pool.query(
      `UPDATE casework.case_contact SET editable_until = now() - interval '1 minute' WHERE id = $1`,
      [latest.id],
    );
    expect(await revise('SYN addendum: the teacher confirmed attendance.')).toEqual({ mode: 'addendum' });
    const [after] = (await contacts()).contacts;
    expect(after).toMatchObject({
      id: latest.id,
      narrative: 'SYN: the child showed their room and talked about the new school.',
      editable: false,
    });
    expect(after.addenda.map((a: { narrative: string }) => a.narrative)).toEqual([
      'SYN addendum: the teacher confirmed attendance.',
    ]);
    const history = (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}`)
        .set(await as('caseworker'))
        .expect(200)
    ).body.history.map((h: { action: string }) => h.action);
    expect(history).toEqual(
      expect.arrayContaining([
        'casework.contact-recorded',
        'casework.contact-edited',
        'casework.contact-addendum',
      ]),
    );
  });
});
