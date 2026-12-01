import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, daysBetween } from '../src/modules/casework/internal/ooh-requirements.js';
import { dayIn } from '../src/modules/casework/internal/ooh-fact-port.js';
import { ago, approvedRemoval, DAY, decide, openCase } from './oohc-flow.js';
import { noteFields, startTenant, type SyntheticUser, tenantQuery, type TestTenant } from './support.js';

/**
 * Increment 233 (OOH-2, 3, 4; UI; B6, B12, B15): the out-of-home requirements of a service case
 * and the right-rail summary, ticked from real records through the fact sources (casework and
 * court). Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');
type T = TestTenant & { users: Record<string, SyntheticUser> };
type Item = { item: string; status: string; dueOn: string | null; completedOn: string | null };
type Child = {
  childPersonId: string;
  removalOn: string;
  inCare: boolean;
  placementOn: string | null;
  checklists: Record<'entry' | 'first60' | 'ongoing' | 'nextSteps', Item[]>;
};

const dateAgo = (days: number) => ago(days).slice(0, 10);
const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString();

describe.skipIf(!url)('Increment 233: out-of-home requirements and summary', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const summary = async () =>
    (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}/out-of-home/summary`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
  const item = (c: Child, list: keyof Child['checklists'], key: string) =>
    c.checklists[list].find((i) => i.item === key)!;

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
    await tenantQuery(
      t.pool,
      t.agencyId,
      `INSERT INTO provider.provider_ref (id, agency_id, external_id, name, type, licence_status, capacity, address, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, 'SYN-PRV-233', 'SYN Birch Family Home', 'foster-home', 'licensed', 2, '5 SYN Lane, Synville', $2, $2)`,
      [t.agencyId, t.users['supervisor']!.id],
    );
    const opened = await openCase(api, as, t.users, 'Willowsyn');
    Object.assign(s, { case: opened.caseId, child: opened.child, parent: opened.parent });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('a case with no removal has no children and an empty timeline', async () => {
    const view = await summary();
    expect(view).toMatchObject({
      caseId: s['case'],
      table: { key: 'casework.ooh-requirements', version: 1 },
      children: [],
      timeline: [],
      nextSteps: [],
      kpis: { children: [], nextHearing: null, nextDue: [], courtVisible: true },
    });
    expect(view.sources.map((x: { key: string }) => x.key).sort()).toEqual(
      [
        'assessment',
        'casework',
        'case-plan',
        'health-passport',
        'contact',
        'court',
        'documents',
        'person',
        'person-health',
        // Video 10 validation: the Health › Examination and Medication records.
        'person-health-details',
        'removal',
        // Increment 240: the youth transition plan source.
        'transition-plan',
      ].sort(),
    );
  });

  it('after the removal: due dates from the removal date, untracked items, KPIs', async () => {
    s['removal'] = await approvedRemoval(api, as, s['case']!, s['child']!, { removedAt: ago(10) });
    const view = await summary();
    expect(view.children).toHaveLength(1);
    const c = view.children[0] as Child;
    expect(c).toMatchObject({ childPersonId: s['child'], inCare: true, placementOn: null });
    expect(item(c, 'entry', 'removal')).toMatchObject({ status: 'done', completedOn: c.removalOn });
    expect(item(c, 'entry', 'placement').status).toBe('due');
    expect(item(c, 'entry', 'petition').status).toBe('due');
    expect(item(c, 'entry', 'citizenship').status).toBe('due');
    // Video 10 validation tracks the 5-day physical from the health records: none, 10 days after removal.
    expect(item(c, 'entry', 'physical-5-day').status).toBe('overdue');
    // Increment 229 registers the health passport source: due until a passport is given.
    expect(item(c, 'entry', 'health-passport').status).toBe('due');
    expect(item(c, 'first60', 'service-plan')).toMatchObject({
      status: 'due',
      dueOn: addDays(c.removalOn, 60),
    });
    expect(item(c, 'first60', 'adjudication').dueOn).toBe(addDays(c.removalOn, 30));
    // Increment 239 registers the case plan source: due until a case plan is approved.
    expect(item(c, 'first60', 'case-plan').status).toBe('due');
    expect(item(c, 'ongoing', 'transition-plan').status).toMatch(/not-applicable|not-tracked/);
    // No placement yet: the B6 next steps wait for one.
    expect(c.checklists.nextSteps).toEqual([]);
    expect(view.kpis.children[0]).toMatchObject({
      childPersonId: s['child'],
      daysInCare: daysBetween(c.removalOn, view.today),
      currentPlacement: null,
      legalStatus: null,
    });
    expect(view.kpis.nextDue.length).toBeGreaterThan(0);
    expect(view.kpis.nextDue.every((i: Item) => i.status === 'due' || i.status === 'overdue')).toBe(true);
    expect(view.nextSteps.every((n: { source: string }) => n.source === 'checklist')).toBe(true);
    expect(view.nextSteps).toHaveLength(3);
    expect(view.timeline).toEqual([
      expect.objectContaining({ kind: 'removal', childPersonId: s['child'], on: c.removalOn, until: null }),
    ]);
  });

  it('court, placement, assessment and contact records tick the items and fill the KPIs and timeline', async () => {
    const hearingAt = inDays(5);
    const petition = (
      await api()
        .post(`/api/v1/court/cases/${s['case']}/petitions`)
        .set(await as('caseworker'))
        .send({ childPersonId: s['child'], type: 'cina', filedOn: dateAgo(9), court: 'SYN Juvenile Court' })
        .expect(201)
    ).body.id as string;
    const shelter = (
      await api()
        .post(`/api/v1/court/petitions/${petition}/hearings`)
        .set(await as('caseworker'))
        .send({ type: 'shelter', scheduledAt: ago(9), judge: 'SYN Judge' })
        .expect(201)
    ).body.id as string;
    await api()
      .post(`/api/v1/court/hearings/${shelter}/outcome`)
      .set(await as('caseworker'))
      .send({ status: 'held', heldAt: ago(9) })
      .expect(201);
    await api()
      .post(`/api/v1/court/hearings/${shelter}/order`)
      .set(await as('caseworker'))
      .send({
        orderedOn: dateAgo(9),
        type: 'shelter-care',
        contraryToWelfare: true,
        reasonableEffortsPrevent: true,
      })
      .expect(201);
    await api()
      .post(`/api/v1/court/cases/${s['case']}/custody`)
      .set(await as('caseworker'))
      .send({ childPersonId: s['child'], custodian: 'agency', fromOn: dateAgo(9) })
      .expect(201);
    await api()
      .post(`/api/v1/court/petitions/${petition}/hearings`)
      .set(await as('caseworker'))
      .send({ type: 'adjudicatory', scheduledAt: hearingAt, judge: 'SYN Judge' })
      .expect(201);
    const providers = (
      await api()
        .get('/api/v1/provider/providers')
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    const provider = providers.find((p: { externalId: string }) => p.externalId === 'SYN-PRV-233');
    await api()
      .post(`/api/v1/casework/removals/${s['removal']}/placements`)
      .set(await as('caseworker'))
      .send({
        providerId: provider.id,
        startAt: ago(8),
        details: {
          responseAccepted: 'yes',
          structure: 'regular-foster-care',
          relationshipToChild: 'non-relative',
          luggage: { had: 'yes' },
        },
        justification: 'SYN: no relative could take the child.',
      })
      .expect(201);
    // A placement waits for the supervisor; the checklist counts it once approved.
    let c = (await summary()).children[0] as Child;
    expect(item(c, 'entry', 'placement').status).toBe('due');
    // Outside office hours only the director may approve (Q8-5).
    const approved = await decide(api, as, 'casework.placement');
    if (approved.status !== 201)
      expect((await decide(api, as, 'casework.placement', 'approve', 'director')).status).toBe(201);
    // The out-of-home safety assessment for the new placement, completed two days ago.
    await tenantQuery(
      t.pool,
      t.agencyId,
      `INSERT INTO casework.case_assessment
         (id, agency_id, case_id, template, child_person_id, child_person_ids, form_response_id, result,
          status, submitted_at, decided_at, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, $2, 'safe-c-ohp', $3, ARRAY[$3]::uuid[], gen_random_uuid(), 'safe',
               'approved', $4, $4, $5, $5)`,
      [t.agencyId, s['case'], s['child'], ago(2), t.users['supervisor']!.id],
    );
    const visitAt = new Date(Date.now() - 3_600_000).toISOString();
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/contacts`)
      .set(await as('caseworker'))
      .send({
        type: 'face-to-face',
        purposes: ['caseworker-visit'],
        participantPersonIds: [s['child'], s['parent']],
        ...noteFields(visitAt, [s['child']!]),
        narrative: 'SYN: visited the child at the foster home with the parent.',
      })
      .expect(201);

    const view = await summary();
    c = view.children[0] as Child;
    for (const k of ['petition', 'hearing', 'court-order', 'legal-custody', 'placement', 'safety-assessment'])
      expect(item(c, 'entry', k).status, k).toBe('done');
    expect(item(c, 'entry', 'petition').completedOn).toBe(dateAgo(9));
    expect(item(c, 'first60', 'custody-change').status).toBe('done');
    expect(item(c, 'first60', 'adjudication').status).toBe('due');
    expect(item(c, 'ongoing', 'caseworker-visit').status).toBe('done');
    expect(item(c, 'ongoing', 'contact-parents').status).toBe('done');
    expect(c.placementOn).toBeTruthy();

    // B6: the next steps from the placement; the court order came before it, the safety check after.
    expect(item(c, 'nextSteps', 'court-order-upload').status).toBe('due');
    expect(item(c, 'nextSteps', 'safety-checks').status).toBe('done');
    expect(view.nextSteps.some((n: { source: string; item: string }) => n.source === 'placement')).toBe(true);
    expect(view.nextSteps.some((n: { item: string }) => n.item === 'safety-checks')).toBe(false);

    const kpi = view.kpis.children[0];
    expect(kpi.currentPlacement).toMatchObject({
      kind: 'placement',
      name: 'SYN Birch Family Home',
      startOn: c.placementOn,
    });
    expect(kpi.legalStatus).toMatchObject({ fromOn: dateAgo(9) });
    expect(kpi.legalStatus.label).toBeTruthy();
    expect(view.kpis.nextHearing).toMatchObject({
      on: dayIn(new Date(Date.parse(hearingAt)), 'America/Chicago'),
      childPersonId: s['child'],
    });
    const kinds = new Set(view.timeline.map((e: { kind: string }) => e.kind));
    for (const k of ['removal', 'placement', 'custody', 'petition', 'hearing', 'order'])
      expect(kinds).toContain(k);
    const dates = view.timeline.map((e: { on: string | null }) => e.on ?? '');
    expect(dates).toEqual([...dates].sort().reverse());
    expect(view.timeline.find((e: { status: string | null }) => e.status === 'scheduled')).toBeTruthy();
  });

  it('requirements for one child; a child with no removal is not found; others may not read', async () => {
    const one = (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}/out-of-home/requirements?childId=${s['child']}`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    expect(one.children.map((c: Child) => c.childPersonId)).toEqual([s['child']]);
    expect(one.kpis).toBeUndefined();
    await api()
      .get(`/api/v1/casework/cases/${s['case']}/out-of-home/requirements?childId=${s['parent']}`)
      .set(await as('caseworker'))
      .expect(404);
    await api()
      .get(`/api/v1/casework/cases/${s['case']}/out-of-home/requirements?childId=not-a-uuid`)
      .set(await as('caseworker'))
      .expect(422);
    await api()
      .get(`/api/v1/casework/cases/${s['case']}/out-of-home/summary`)
      .set(await as('intakeWorker'))
      .expect(403);
  });
});
