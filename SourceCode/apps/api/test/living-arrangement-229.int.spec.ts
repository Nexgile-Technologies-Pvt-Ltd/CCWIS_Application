import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ago, approvedRemoval, caseView, openCase } from './oohc-flow.js';
import { startTenant, type SyntheticUser, tenantQuery, type TestTenant } from './support.js';

/**
 * Increment 229 (OOH-D-37, 42, 43, 45, 46, 47; spec part B, B7): a returned living arrangement
 * stays open, is corrected and sent again; one in Review is corrected by its worker; overlap is
 * checked again on edit; approval writes the structured hospitalization details and tells the
 * approver to check them; the health passport; the out-of-home rule. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');
type T = TestTenant & { users: Record<string, SyntheticUser> };
const day = (iso: string) => iso.slice(0, 10);

describe.skipIf(!url)(
  'Increment 229: living arrangement correction, hospitalization, health passport',
  () => {
    let t: T;
    const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
    const api = () => request(t.app.getHttpServer());
    const s: Record<string, string> = {};
    const la = () => `/api/v1/casework/cases/${s['case']}/living-arrangements`;
    const row = async (id: string) =>
      (await caseView(api, as, s['case']!)).livingArrangements.find((a: { id: string }) => a.id === id);
    /** The pending living-arrangement approval of one arrangement, decided by the supervisor. */
    const decideOne = async (id: string, decision: 'approve' | 'return', note = 'SYN: check the dates') => {
      const [item] = await tenantQuery<{ id: string; version: number }>(
        t.pool,
        t.agencyId,
        `SELECT id, version FROM workflow.approval_request
        WHERE subject_type = 'casework.living-arrangement' AND subject_id = $1 AND status = 'pending'`,
        [id],
      );
      expect(item, `pending approval of ${id}`).toBeTruthy();
      return api()
        .post(`/api/v1/work/approvals/${item!.id}/decide`)
        .set(await as('supervisor'))
        .set('If-Match', String(item!.version))
        .send({ decision, note });
    };
    const hospital = {
      hospitalName: 'SYN Lakeside Hospital',
      erVisit: 'yes',
      erStartAt: ago(12),
      reason: 'allergic-reaction',
      overstay: 'no',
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
          director: ['director'],
          outsider: ['caseworker'],
        },
        { productDefaults: true },
      )) as T;
      const opened = await openCase(api, as, t.users, 'Correctfield');
      Object.assign(s, { case: opened.caseId, child: opened.child, parent: opened.parent });
    });

    afterAll(async () => {
      await t?.close();
    });

    it('B7 fields: the hospital phone is optional, an overstay needs its reason, discharge values come from their lists', async () => {
      const er = { childPersonId: s['child'], type: 'er-medical', startAt: ago(12) };
      const overstay = await api()
        .post(la())
        .set(await as('caseworker'))
        .send({ ...er, details: { hospitalization: { ...hospital, overstay: 'yes' } } })
        .expect(422);
      expect(overstay.body.details[0]).toMatchObject({
        field: 'hospitalization.overstayReason',
        code: 'REQUIRED',
      });
      const freeText = await api()
        .post(la())
        .set(await as('caseworker'))
        .send({
          ...er,
          details: { hospitalization: { ...hospital, placementAfterDischarge: 'SYN kin home' } },
        })
        .expect(422);
      expect(freeText.body.details[0].field).toBe('hospitalization.placementAfterDischarge');
      const created = await api()
        .post(la())
        .set(await as('caseworker'))
        .send({
          ...er,
          details: {
            hospitalization: {
              ...hospital,
              dischargeRecommendation: 'home-with-caregiver',
              placementAfterDischarge: 'current-placement',
            },
          },
        })
        .expect(201);
      expect(created.body.status).toBe('submitted');
      s['er'] = created.body.id;
    });

    it('OOH-D-42: the worker corrects one in Review; others may not; a return keeps it open; edit and send again', async () => {
      const id = s['er']!;
      const current = await row(id);
      const body = {
        type: 'er-medical',
        startAt: current.startAt,
        details: { hospitalization: { ...hospital, hospitalName: 'SYN Lakeside Hospital East' } },
      };
      await api()
        .put(`/api/v1/casework/living-arrangements/${id}`)
        .set(await as('outsider'))
        .set('If-Match', String(current.version))
        .send(body)
        .expect(403);
      await api()
        .put(`/api/v1/casework/living-arrangements/${id}`)
        .set(await as('caseworker'))
        .set('If-Match', String(current.version + 5))
        .send(body)
        .expect(409);
      const edited = await api()
        .put(`/api/v1/casework/living-arrangements/${id}`)
        .set(await as('caseworker'))
        .set('If-Match', String(current.version))
        .send(body)
        .expect(200);
      expect(edited.body).toMatchObject({ status: 'submitted' });
      expect(edited.body.details.hospitalization).toMatchObject({
        hospitalName: 'SYN Lakeside Hospital East',
        type: 'medical',
      });
      // A runaway's report deadline differs: the type cannot change into it.
      const typeChange = await api()
        .put(`/api/v1/casework/living-arrangements/${id}`)
        .set(await as('caseworker'))
        .set('If-Match', String(edited.body.version))
        .send({ type: 'runaway', startAt: current.startAt })
        .expect(422);
      expect(typeChange.body.details[0].code).toBe('TYPE_CHANGE');

      expect((await decideOne(id, 'return', 'SYN: the ER start is wrong')).status).toBe(201);
      const returned = await row(id);
      expect(returned).toMatchObject({
        status: 'returned',
        endAt: null,
        decisionNote: 'SYN: the ER start is wrong',
      });
      await api()
        .post(`/api/v1/casework/living-arrangements/${id}/resubmit`)
        .set(await as('supervisor'))
        .expect(403);
      const fixed = await api()
        .put(`/api/v1/casework/living-arrangements/${id}`)
        .set(await as('caseworker'))
        .set('If-Match', String(returned.version))
        .send({ ...body, details: { hospitalization: { ...hospital, erStartAt: ago(11) } } })
        .expect(200);
      expect(fixed.body.status).toBe('returned');
      const again = await api()
        .post(`/api/v1/casework/living-arrangements/${id}/resubmit`)
        .set(await as('caseworker'))
        .set('If-Match', String(fixed.body.version))
        .expect(201);
      expect(again.body).toMatchObject({ status: 'submitted', decisionNote: null });
      const trail = await api()
        .get(`/api/v1/approvals/subjects/casework.living-arrangement/${id}/trail`)
        .set(await as('caseworker'))
        .expect(200);
      expect(trail.body.map((r: { status: string }) => r.status)).toEqual(['returned', 'pending']);
    });

    it('OOH-D-46, 47: approval writes Health › Hospitalization details and returns the message', async () => {
      const decided = await decideOne(s['er']!, 'approve');
      expect(decided.status).toBe(201);
      expect(decided.body.message).toContain('Person Profile → Health tab → Hospitalization sub tab');
      expect(decided.body.link).toEqual({
        path: `/app/persons/${s['child']}`,
        query: { section: 'hospitalization' },
      });
      const [record] = await tenantQuery<{ details: { hospitalization: Record<string, unknown> } }>(
        t.pool,
        t.agencyId,
        `SELECT details FROM person.health_record WHERE person_id = $1 AND type = 'hospitalization'`,
        [s['child']],
      );
      expect(record!.details.hospitalization).toMatchObject({
        hospitalName: 'SYN Lakeside Hospital',
        hospitalizationType: 'medical',
        overstay: 'no',
        reason: 'allergic-reaction',
        livingArrangementId: s['er'],
      });
      expect(record!.details.hospitalization['erVisitOn']).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(await row(s['er']!)).toMatchObject({ status: 'active', endAt: null });
      // An approved arrangement is no longer corrected this way.
      const approved = await row(s['er']!);
      await api()
        .put(`/api/v1/casework/living-arrangements/${s['er']}`)
        .set(await as('caseworker'))
        .set('If-Match', String(approved.version))
        .send({ type: 'er-medical', startAt: approved.startAt, details: { hospitalization: hospital } })
        .expect(422);
    });

    it('B7 overlap: hospital against hospital and kin against kin only; re-checked on edit', async () => {
      const send = (body: Record<string, unknown>, status: number) =>
        as('caseworker').then((h) => api().post(la()).set(h).send(body).expect(status));
      // Another hospital type during the approved ER stay is refused; a summer camp or a juvenile
      // services facility may overlap it.
      const psych = await send(
        {
          childPersonId: s['child'],
          type: 'inpatient-psychiatric',
          startAt: ago(10),
          details: { hospitalization: hospital },
        },
        422,
      );
      expect(psych.body.details[0].code).toBe('OVERLAP');
      await send({ childPersonId: s['child'], type: 'summer-camp', startAt: ago(10) }, 201);
      await send({ childPersonId: s['child'], type: 'juvenile-services-facility', startAt: ago(10) }, 201);
      // Kin against kin is refused; kin against a hospital is not.
      const kin = {
        childPersonId: s['child'],
        type: 'relative-fictive-kin',
        details: { relationshipToChild: 'grandparent' },
      };
      const first = (await send({ ...kin, startAt: ago(9) }, 201)).body;
      expect((await send({ ...kin, startAt: ago(8) }, 422)).body.details[0].code).toBe('OVERLAP');
      // The first kin home ends; a second one after it is accepted, and moving its start onto the
      // first by an edit is refused (the overlap check runs again on edit).
      await api()
        .post(`/api/v1/casework/living-arrangements/${first.id}/end`)
        .set(await as('caseworker'))
        .send({ endAt: ago(7) })
        .expect(201);
      const second = (await send({ ...kin, startAt: ago(6) }, 201)).body;
      const moved = await api()
        .put(`/api/v1/casework/living-arrangements/${second.id}`)
        .set(await as('caseworker'))
        .set('If-Match', String(second.version))
        .send({ type: 'relative-fictive-kin', startAt: ago(8), details: kin.details })
        .expect(422);
      expect(moved.body.details[0].code).toBe('OVERLAP');
      const later = await api()
        .put(`/api/v1/casework/living-arrangements/${second.id}`)
        .set(await as('caseworker'))
        .set('If-Match', String(second.version))
        .send({ type: 'relative-fictive-kin', startAt: ago(5), details: kin.details })
        .expect(200);
      expect(later.body).toMatchObject({ status: 'submitted', version: second.version + 1 });
    });

    it('B7 health passport: recorded for the child’s living arrangement by the family worker', async () => {
      const url_ = `/api/v1/casework/cases/${s['case']}/health-passports`;
      const body = {
        childPersonId: s['child'],
        subjectType: 'casework.living-arrangement',
        subjectId: s['er'],
        provided: 'yes',
        providedOn: day(ago(1)),
      };
      await api()
        .post(url_)
        .set(await as('outsider'))
        .send(body)
        .expect(403);
      const wrongChild = await api()
        .post(url_)
        .set(await as('caseworker'))
        .send({ ...body, childPersonId: s['parent'] })
        .expect(422);
      expect(wrongChild.body.details[0].code).toBe('NOT_A_CHILD');
      const unknown = await api()
        .post(url_)
        .set(await as('caseworker'))
        .send({ ...body, subjectType: 'casework.placement' })
        .expect(422);
      expect(unknown.body.details[0].code).toBe('NOT_THE_CHILDS');
      await api()
        .post(url_)
        .set(await as('caseworker'))
        .send({ ...body, providedOn: day(new Date(Date.now() + 3 * 86_400_000).toISOString()) })
        .expect(422);
      const saved = await api()
        .post(url_)
        .set(await as('caseworker'))
        .send(body)
        .expect(201);
      expect(saved.body).toMatchObject({ provided: 'yes', subjectType: 'casework.living-arrangement' });
      const list = await api()
        .get(url_)
        .set(await as('supervisor'))
        .expect(200);
      expect(list.body).toHaveLength(1);
      await api()
        .get(url_)
        .set(await as('outsider'))
        .expect(403);
      const [audit] = await tenantQuery<{ n: string }>(
        t.pool,
        t.agencyId,
        `SELECT count(*)::text AS n FROM audit.audit_event WHERE action = 'casework.health-passport-recorded'`,
        [],
      );
      expect(audit!.n).toBe('1');
    });

    it('the out-of-home rule: a child with an Out of Home program records living arrangements on the placement tab', async () => {
      const records = `/api/v1/persons/${s['child']}/records`;
      const before = await api()
        .get(records)
        .set(await as('caseworker'))
        .expect(200);
      expect(before.body.livingArrangementCase).toBeNull();
      await approvedRemoval(api, as, s['case']!, s['child']!);
      const after = await api()
        .get(records)
        .set(await as('caseworker'))
        .expect(200);
      expect(after.body.livingArrangementCase).toBe(s['case']);
      const refused = await api()
        .post(`${records}/living-arrangement`)
        .set(await as('caseworker'))
        .send({ answers: {} })
        .expect(422);
      expect(refused.body.details[0].code).toBe('USE_PLACEMENT_TAB');
    });
  },
);
