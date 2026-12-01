import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { expect } from 'vitest';
import { ADMIN_GRANTS } from './config-override.js';
import { screenedInNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, tenantQuery, type TestTenant } from './support.js';

/**
 * Title IV-E redetermination tests (increments 15, 170, 191): a court-ordered removal two days ago,
 * a licensed placement, the CTW and RE order, and an approved eligible initial determination, which
 * lists review period 1. Synthetic data only.
 */
const SIGNATURE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
export const SUPPORTING = {
  citizenshipVerified: 'SYN birth certificate',
  ageVerified: 'SYN birth certificate',
  assetVerified: 'SYN client reported',
  ssiVerified: 'SYN not receiving',
  financialInfo: 'yes',
  financialVerified: 'SYN case record',
};
export type T = TestTenant & { users: Record<string, SyntheticUser> };
export const DAY = 86_400_000;
export const chicago = (d: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(d);

export interface DeterminationRow {
  id: string;
  periodNo: number;
  periodStart: string | null;
  periodEnd: string | null;
  status: string;
  outcome: string | null;
}

export function iveRedetFlow(tenant: () => T, now: () => Date) {
  const as = async (u: string) => ({ Authorization: `Bearer ${await tenant().token(tenant().users[u]!)}` });
  const api = () => request(tenant().app.getHttpServer());
  /** Ids: case, removal, petition, initial, removedOn, child. */
  const s: Record<string, string> = {};
  const approve = async (who: string, kind: string) => {
    const list = await api()
      .get('/api/v1/work/approvals')
      .set(await as(who))
      .expect(200);
    const item = list.body.find((a: { kind: string }) => a.kind === kind);
    expect(item, `pending ${kind}`).toBeTruthy();
    await api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as(who))
      .set('If-Match', String(item.version))
      .send({ decision: 'approve' })
      .expect(201);
  };
  const determinations = async () =>
    (
      await api()
        .get('/api/v1/eligibility/determinations?scope=all')
        .set(await as('ivesup'))
        .expect(200)
    ).body as DeterminationRow[];
  const view = async (id: string, who = 'ivespec') =>
    (
      await api()
        .get(`/api/v1/eligibility/determinations/${id}`)
        .set(await as(who))
        .expect(200)
    ).body;
  /** The specialist signs and sends; the IV-E supervisor signs and approves (increment 170). */
  const sign = async (id: string) => {
    await api()
      .post(`/api/v1/eligibility/determinations/${id}/transitions/submit`)
      .set(await as('ivespec'))
      .send({
        narrative: 'SYN: determination complete.',
        signature: SIGNATURE,
        signedOn: chicago(now()),
      })
      .expect(201);
    await api()
      .post(`/api/v1/eligibility/determinations/${id}/review`)
      .set(await as('ivesup'))
      .send({ decision: 'approve', signature: SIGNATURE, signedOn: chicago(now()) })
      .expect(201);
  };
  const order = async (findings: Record<string, boolean>) => {
    const hearing = (
      await api()
        .post(`/api/v1/court/petitions/${s['petition']}/hearings`)
        .set(await as('caseworker'))
        .send({ type: 'review', scheduledAt: new Date(Date.now() - DAY).toISOString() })
        .expect(201)
    ).body.id;
    await api()
      .post(`/api/v1/court/hearings/${hearing}/outcome`)
      .set(await as('caseworker'))
      .send({ status: 'held', heldAt: new Date(Date.now() - DAY).toISOString() })
      .expect(201);
    await api()
      .post(`/api/v1/court/hearings/${hearing}/order`)
      .set(await as('caseworker'))
      .send({ orderedOn: chicago(new Date(Date.now() - DAY)), type: 'review', ...findings })
      .expect(201);
  };
  const run = async (id: string, worksheet?: Record<string, unknown>) => {
    if (worksheet) {
      const { version } = await view(id);
      await api()
        .put(`/api/v1/eligibility/determinations/${id}/worksheet`)
        .set(await as('ivespec'))
        .set('If-Match', String(version))
        .send({ answers: worksheet })
        .expect(200);
    }
    await api()
      .post(`/api/v1/eligibility/determinations/${id}/determine`)
      .set(await as('ivespec'))
      .expect(201);
    return view(id);
  };

  const start = async () =>
    (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        director: ROLE_GRANTS['director']!,
        ivespec: ROLE_GRANTS['ivespec']!,
        ivesup: ROLE_GRANTS['ivesup']!,
        admin: ADMIN_GRANTS,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        director: ['director'],
        ivespec: ['ivespec'],
        ivesup: ['ivesup'],
        adminOne: ['admin'],
        adminTwo: ['admin'],
      },
      { productDefaults: true },
    )) as T;

  /** The removal, placement, court order and approved initial determination. */
  const approvedInitial = async () => {
    const t = tenant();
    await tenantQuery(
      t.pool,
      t.agencyId,
      `INSERT INTO provider.provider_ref (id, agency_id, external_id, name, type, licence_status, capacity, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, 'SYN-PRV-8', 'SYN Foster Home Oak', 'foster-home', 'licensed', 2, $2, $2)`,
      [t.agencyId, t.users['supervisor']!.id],
    );
    const opened = await screenedInNeglectReport(api, as, t.users['caseworker']!.id);
    s['child'] = opened.child;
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
    await approve('director', 'investigation.case-request');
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
    const removedAt = new Date(Date.now() - 2 * DAY).toISOString();
    s['removedOn'] = chicago(new Date(removedAt));
    await tenantQuery(t.pool, t.agencyId, `UPDATE person.person SET us_citizen = 'yes' WHERE id = $1`, [
      opened.child,
    ]);
    s['removal'] = (
      await api()
        .post(`/api/v1/casework/cases/${s['case']}/removals`)
        .set(await as('caseworker'))
        .send({
          childPersonId: opened.child,
          removedAt,
          manner: 'court-ordered',
          reasons: ['neglect'],
          caretakerStructure: 'single-female',
          legalCustody: 'agency',
          circumstances: 'SYN: removed after the child was found alone.',
          noUnsafeReason: 'SYN: emergency removal before the safety assessment.',
        })
        .expect(201)
    ).body.id;
    await api()
      .post(`/api/v1/casework/removals/${s['removal']}/transitions/submit`)
      .set(await as('caseworker'))
      .expect(201);
    await approve('director', 'casework.removal');
    const providers = await api()
      .get('/api/v1/provider/providers')
      .set(await as('caseworker'))
      .expect(200);
    await api()
      .post(`/api/v1/casework/removals/${s['removal']}/placements`)
      .set(await as('caseworker'))
      .send({
        providerId: providers.body[0].id,
        setting: 'foster-family-non-relative',
        startAt: removedAt,
        justification: 'SYN: no relative available.',
      })
      .expect(201);
    await approve('supervisor', 'casework.placement');
    s['petition'] = (
      await api()
        .post(`/api/v1/court/cases/${s['case']}/petitions`)
        .set(await as('caseworker'))
        .send({
          childPersonId: opened.child,
          type: 'cina',
          filedOn: chicago(new Date(Date.now() - DAY)),
          court: 'SYN Court',
        })
        .expect(201)
    ).body.id;
    await order({ contraryToWelfare: true, reasonableEffortsPrevent: true });
    const [initial] = await determinations();
    s['initial'] = initial!.id;
    await api()
      .post(`/api/v1/eligibility/determinations/${s['initial']}/transitions/assign`)
      .set(await as('ivesup'))
      .send({ specialistId: t.users['ivespec']!.id })
      .expect(201);
    const v = await run(s['initial']!, {
      householdSize: 3,
      monthlyIncome: 400,
      countableAssets: 500,
      ...SUPPORTING,
      agencyResponsible: 'yes',
      ctwSubject: opened.parent,
      deprivation: [{ parent: opened.parent, deprived: 'yes', factor: 'death', deathOn: '2025-01-01' }],
      specifiedRelatives: [{ person: opened.parent, lastLivedWithOn: s['removedOn'] }],
    });
    expect(v.outcome).toBe('eligible-reimbursable');
    await sign(s['initial']!);
  };

  return { as, api, s, approve, determinations, view, sign, order, run, start, approvedInitial };
}
