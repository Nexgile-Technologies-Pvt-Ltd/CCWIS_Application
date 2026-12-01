import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN_GRANTS, overrideRule } from './config-override.js';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 173 (CJAMS regression suites "ROA CPS - In State" ROAIS-001..007 and "ROA CPS - OOS"
 * ROAOOS-001..010): an ROA-CPS intake records the reporter, the narrative, the History Clearance
 * Information and the ROA CPS tab; it has no SDM, allegations or incident details. The Decision tab
 * reads "Request to close ROA CPS", "ROA-CPS" and "Progress ROA"; the supervisor recommends closing
 * (no screen out). In state closes at intake; out of state opens a service case. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('Request of assistance (CPS) end to end', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};

  const view = async (id: string, who = 'intakeWorker') =>
    (
      await api()
        .get(`/api/v1/intake/reports/${id}`)
        .set(await as(who))
        .expect(200)
    ).body;
  const create = async (purpose: string) =>
    (
      await api()
        .post('/api/v1/intake/reports')
        .set(await as('intakeWorker'))
        .send({ channel: 'roa', purpose })
        .expect(201)
    ).body.id as string;
  const narrative = async (id: string) => {
    const v = await view(id);
    await api()
      .patch(`/api/v1/intake/reports/${id}`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(v.version))
      .send({
        reporterName: 'SYN Reporter',
        reporterRole: 'social-services',
        narrative: 'SYN: the neighbouring county asks us to see a family who moved here.',
        historyClearanceInfo: 'Not Available',
      })
      .expect(200);
  };
  const details = async (id: string, answers: object, expected = 200) => {
    const v = await view(id);
    return api()
      .put(`/api/v1/intake/reports/${id}/details`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(v.version))
      .send({ answers })
      .expect(expected);
  };
  const submit = async (id: string, expected = 201) => {
    const v = await view(id);
    return api()
      .post(`/api/v1/intake/reports/${id}/transitions/submit`)
      .set(await as('intakeWorker'))
      .set('If-Match', String(v.version))
      .send({ supervisorId: t.users['supervisor']!.id, workerStatus: 'review' })
      .expect(expected);
  };
  const decide = async (id: string, decision: string, expected = 201) => {
    const v = await view(id, 'supervisor');
    return api()
      .post(`/api/v1/intake/reports/${id}/decision`)
      .set(await as('supervisor'))
      .set('If-Match', String(v.version))
      .send({ decision, note: 'SYN reviewed' })
      .expect(expected);
  };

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

  it('ROAIS-002/003: no screening; reporter, narrative, history clearance and the ROA CPS tab', async () => {
    s['in'] = await create('roa-cps');
    const draft = await view(s['in']);
    expect(draft).toMatchObject({
      workflowKey: 'roa-cps.report',
      screening: null,
      sdm: null,
      intake: {
        screens: false,
        opensCase: false,
        detailsLabel: 'ROA CPS',
        decisionActions: ['screen-in', 'return'],
        decisionLabels: { 'screen-in': 'Recommended to close ROA CPS', return: 'Return to Worker' },
      },
      details: { formKey: 'roa-cps.details' },
    });
    expect(draft.submitChecks.map((c: { key: string }) => c.key)).toEqual([
      'narrative-recorded',
      'reporter-recorded',
      'history-clearance-recorded',
      'details-recorded',
      'delay-reason-when-late',
    ]);
    await submit(s['in'], 422);
    await narrative(s['in']);
    // CPS ID is mandatory in state; the tribal and court types are retired.
    const refused = await details(s['in'], { serviceType: 'home-study', sourceType: 'in-state' }, 422);
    expect(refused.body.details.map((d: { field: string }) => d.field)).toEqual(['cpsId']);
    await details(s['in'], { serviceType: 'home-study', sourceType: 'tribal', cpsId: 'SYN-1' }, 422);
    // ROA State in state is the agency's own state (intake.roa-settings), whatever is sent.
    await details(s['in'], {
      serviceType: 'home-study',
      suggestedResource: 'family-preservation',
      sourceType: 'in-state',
      jurisdiction: 'SYN Neighbouring County',
      cpsId: 'SYN-CPS-0001',
      roaStateHome: 'Somewhere else',
    });
    const recorded = await view(s['in']);
    expect(recorded.details.answers).toMatchObject({ cpsId: 'SYN-CPS-0001' });
    expect(recorded.details.answers.roaStateHome ?? null).toBeNull();
    expect(recorded.decisionRows).toEqual([
      { subType: 'roa-cps', codeTable: 'intake-complaint-type', recommendation: null },
    ]);
  });

  it("ROA-20: an in-state request needs the agency's own state; the AFCARS state code or the ROA setting gives it", async () => {
    // Product default: neither is set. The read-only field says so, the checklist and submit refuse.
    const unset = await view(s['in']!);
    expect(unset.detailsContext['roa.homeState']).toMatch(/^Not set: your agency's own state is not set/);
    const check = unset.submitChecks.find((c: { key: string }) => c.key === 'details-recorded');
    expect(check).toMatchObject({
      met: false,
      detail: expect.stringMatching(/^ROA state: your agency's own state/),
    });
    const refused = await submit(s['in']!, 422);
    expect(refused.body.message).toMatch(/intake.roa-settings, home-state/);
    // The agency's AFCARS state code (2-digit state FIPS) is its own state when the ROA setting is empty.
    const setting = (key: string, rules: { id: string; value: string }[]) =>
      overrideRule(api, as, ['adminOne', 'adminTwo'], {
        key,
        payload: {
          key,
          version: 2,
          hitPolicy: key === 'reporting.afcars-agency' ? 'UNIQUE' : 'FIRST',
          inputs: ['setting'],
          outputs: ['value'],
          rules: rules.map((r) => ({ id: r.id, when: [{ eq: r.id }], then: { value: r.value } })),
        },
      });
    await setting('reporting.afcars-agency', [
      { id: 'agency-code', value: '27' },
      { id: 'local-agency', value: '' },
    ]);
    expect((await view(s['in']!)).detailsContext).toEqual({ 'roa.homeState': 'Minnesota' });
    // The ROA setting wins; the saved answer is the server's, whatever the client sends.
    await setting('intake.roa-settings', [{ id: 'home-state', value: 'WI' }]);
    await details(s['in']!, {
      serviceType: 'home-study',
      suggestedResource: 'family-preservation',
      sourceType: 'in-state',
      jurisdiction: 'SYN Neighbouring County',
      cpsId: 'SYN-CPS-0001',
      roaStateHome: 'Somewhere else',
    });
    const set = await view(s['in']!);
    expect(set.detailsContext).toEqual({ 'roa.homeState': 'Wisconsin' });
    expect(set.details.answers.roaStateHome).toBe('Wisconsin');
    expect(set.submitChecks.every((c: { met: boolean }) => c.met)).toBe(true);
  });

  it('ROAIS-004/005: the Decision tab is fixed; the supervisor cannot screen out, only close or return', async () => {
    const sent = await submit(s['in']!);
    expect(sent.body).toMatchObject({
      status: 'pending-approval',
      workerStatus: 'request-close-roa',
      intakeRecommendations: { 'roa-cps': 'progress-roa' },
    });
    await decide(s['in']!, 'screen-out', 422);
    await decide(s['in']!, 'return');
    await submit(s['in']!);
  });

  it('ROAIS-007: "Recommended to close ROA CPS" in state: no case is created', async () => {
    const decided = await decide(s['in']!, 'screen-in');
    expect(decided.body).toMatchObject({ status: 'screened-in', investigationId: null, serviceCaseId: null });
    expect((await view(s['in']!)).statusLabel).toBe('Recommended to close ROA CPS');
  });

  it('ROAOOS: out of state the CPS ID is optional and approval opens a service case', async () => {
    s['oos'] = await create('roa-cps');
    await narrative(s['oos']);
    await details(s['oos'], { serviceType: 'legal', sourceType: 'out-of-state', roaState: 'WI' });
    await submit(s['oos']);
    const decided = await decide(s['oos'], 'screen-in');
    expect(decided.body.serviceCaseId).toEqual(expect.any(String));
    expect(decided.body.investigationId).toBeNull();
    // Increment 190 (ROA-39, ROA OOS suite ROAOOS-009 r45): the ROA OOS case closes on the three
    // CJAMS items; the product's plan and child-in-care checks are off for it.
    const oos = (
      await api()
        .get(`/api/v1/casework/cases/${decided.body.serviceCaseId}`)
        .set(await as('supervisor'))
        .expect(200)
    ).body;
    expect(oos.caseLabel).toBe('ROA-CPS out-of-state service case');
    expect(oos.closureChecks.map((c: { key: string }) => c.key)).not.toEqual(
      expect.arrayContaining(['plan-approved', 'no-child-in-care']),
    );
  });

  it("ROAIS-003 r18: the CPS ID search finds this agency's CPS intakes by number", async () => {
    const cps = await create('cps');
    const { reportNumber } = await view(cps);
    const found = await api()
      .get(`/api/v1/intake/cps-ids?q=${encodeURIComponent(reportNumber.slice(0, -1))}`)
      .set(await as('intakeWorker'))
      .expect(200);
    expect(found.body.map((h: { cpsId: string }) => h.cpsId)).toContain(reportNumber);
    // An ROA report is not a CPS ID; one character is too short a search.
    const { reportNumber: roaNumber } = await view(s['in']!);
    const again = await api()
      .get(`/api/v1/intake/cps-ids?q=${encodeURIComponent(roaNumber)}`)
      .set(await as('intakeWorker'))
      .expect(200);
    expect(again.body).toEqual([]);
    await api()
      .get('/api/v1/intake/cps-ids?q=1')
      .set(await as('intakeWorker'))
      .expect(422);
  });
});
