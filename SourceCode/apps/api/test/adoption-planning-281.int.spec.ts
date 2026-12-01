import { ADOPTION_DISCLOSURE_V3, ADOPTION_PLANNING_COMPLETE, ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN_GRANTS, overrideRule } from './config-override.js';
import { ago, approvedPlacement, approvedRemoval, decide, openCase } from './oohc-flow.js';
import { answerPlanQuestions } from './permanency-b10.js';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 281 (ADP1-35…ADP1-39, ADP2-1…ADP2-5, ADP2-30, ADP2-34, ADP3-1…ADP3-5, ADP3-7…ADP3-10,
 * ADP3-12…ADP3-14, ADP3-16…ADP3-19): the adoption planning stop's sub-steps, each saved on its own;
 * the disclosure checklist's draft ("N answers missing", D14) and its guard on the TPR recommendation;
 * the planning validation listing the incomplete sub-steps (ADP3-5); the optional approved ACA gate
 * (Q5); the supervisor's approval approving the planning step and locking it. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');
type T = TestTenant & { users: Record<string, SyntheticUser> };
const day = (iso: string) => iso.slice(0, 10);
type SubStep = { key: string; label: string; required: boolean; complete: boolean };
const allYes = (except: string[] = []) =>
  Object.fromEntries(
    ADOPTION_DISCLOSURE_V3.sections
      .flatMap((x) => x.fields)
      .filter((x) => x.type === 'radio' && !except.includes(x.key))
      .map((x) => [x.key, 'yes']),
  );

describe.skipIf(!url)('Increment 281: adoption planning sub-steps and the planning approval', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const stepper = async (who = 'caseworker') =>
    (
      await api()
        .get(`/api/v1/casework/adoptions/${s['adoption']}/stepper`)
        .set(await as(who))
        .expect(200)
    ).body;
  const sub = (v: { planning: { subSteps: SubStep[] } }, key: string) =>
    v.planning.subSteps.find((x) => x.key === key)!;
  const court = async (path: string, body: object, status = 201) =>
    api()
      .post(`/api/v1/court/${path}`)
      .set(await as('caseworker'))
      .send(body)
      .expect(status);
  const planning = async (section: string, answers: object, status = 200) => {
    const version = (await stepper()).version;
    return api()
      .put(`/api/v1/casework/adoptions/${s['adoption']}/planning`)
      .set(await as('caseworker'))
      .set('If-Match', String(version))
      .send({ section, answers })
      .expect(status);
  };
  const disclosure = async (answers: object, draft: boolean, status = 200) => {
    const version = (await stepper()).version;
    return api()
      .put(`/api/v1/casework/adoptions/${s['adoption']}/disclosure`)
      .set(await as('caseworker'))
      .set('If-Match', String(version))
      .send({ answers, draft })
      .expect(status);
  };
  const submit = async (status: number) =>
    api()
      .post(`/api/v1/casework/adoptions/${s['adoption']}/disclosure/submit`)
      .set(await as('caseworker'))
      .expect(status);
  const completeTable = (version: number, acaRequired: number) =>
    overrideRule(api, as, ['adminOne', 'adminTwo'], {
      key: 'casework.adoption-planning-complete',
      payload: {
        ...ADOPTION_PLANNING_COMPLETE,
        version,
        rules: ADOPTION_PLANNING_COMPLETE.rules.map((r) =>
          r.id === 'aca' ? { ...r, then: { ...r.then, required: acaRequired } } : r,
        ),
      },
    });
  const details = {
    disclosedOn: day(ago(2)),
    disclosedTo: 'SYN prospective adoptive parents',
    completedBy: 'SYN Case Worker',
    siblingCount: 2,
    documentsList: 'SYN medical summary, SYN school report',
  };

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        director: ROLE_GRANTS['director']!,
        admin: ADMIN_GRANTS,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        director: ['director'],
        adminOne: ['admin'],
        adminTwo: ['admin'],
      },
      { productDefaults: true },
    )) as T;
    const opened = await openCase(api, as, t.users, 'Planfield');
    Object.assign(s, { case: opened.caseId, child: opened.child, parent: opened.parent });
    s['removal'] = await approvedRemoval(api, as, s['case']!, s['child']!);
    await approvedPlacement(t, api, as, s['removal']!, ago(9));
    const plan = (
      await api()
        .post(`/api/v1/casework/cases/${s['case']}/permanency`)
        .set(await as('caseworker'))
        .send({
          childPersonId: s['child'],
          primaryGoal: 'adoption-non-relative',
          concurrentGoal: 'adoption-relative',
          goalSetOn: day(ago(5)),
          justification: 'SYN: reunification was ruled out by the court.',
          parent1PersonId: s['parent'],
        })
        .expect(201)
    ).body.id;
    await answerPlanQuestions(api, await as('caseworker'), s['case']!, plan);
    await api()
      .post(`/api/v1/casework/permanency/${plan}/transitions/submit`)
      .set(await as('caseworker'))
      .expect(201);
    expect((await decide(api, as, 'casework.permanency-plan')).status).toBe(201);
    s['adoption'] = (
      await api()
        .post(`/api/v1/casework/cases/${s['case']}/adoptions`)
        .set(await as('caseworker'))
        .send({ childPersonId: s['child'] })
        .expect(201)
    ).body.id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('the disclosure checklist waits for the TPR recommendation, also from the Adoption tab', async () => {
    const refused = await disclosure({ ...details, ...allYes() }, true, 422);
    expect(JSON.stringify(refused.body)).toContain('STOP_LOCKED');
    await submit(422);
    const v = await stepper();
    expect(v.planning.subSteps.map((x: SubStep) => x.label)).toEqual([
      'Adoption efforts',
      'Emotional ties',
      'Narrative',
      'Applicable child assessment',
      'Disclosure checklist',
    ]);
    // Decision Q5: the approved IV-E applicable child assessment is not required by default.
    expect(sub(v, 'aca')).toMatchObject({ required: false, complete: false });
    expect(v.planning.aca).toBeNull();
    expect(v.planning.notices.map((n: { key: string }) => n.key)).toEqual(
      expect.arrayContaining(['reasonable-efforts', 'emotional-ties']),
    );
  });

  it('after the recommendation each sub-step saves on its own and keeps the others (ADP1-36…ADP2-5)', async () => {
    const petitionId = (
      await court(`cases/${s['case']}/petitions`, {
        childPersonId: s['child'],
        court: 'SYN Juvenile Court',
        type: 'guardianship-tpr',
        filedOn: day(ago(13)),
        otherClientPersonIds: [s['parent']],
      })
    ).body.id;
    const hearingId = (
      await court(`petitions/${petitionId}/hearings`, {
        type: 'tpr-guardianship-uncontested',
        scheduledAt: ago(3),
      })
    ).body.id;
    await court(`hearings/${hearingId}/outcome`, { status: 'held', heldAt: ago(3) });
    await court(`hearings/${hearingId}/order`, {
      orderedOn: day(ago(3)),
      outcomes: ['tpr-granted'],
      note: 'SYN: order details.',
    });
    await api()
      .post(`/api/v1/casework/adoptions/${s['adoption']}/tpr-recommendation`)
      .set(await as('caseworker'))
      .send({ answers: { recommendationReason: 'neglect' } })
      .expect(201);

    const providers = (
      await api()
        .get(`/api/v1/casework/adoptions/${s['adoption']}/tie-providers`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    expect(Array.isArray(providers)).toBe(true);
    const tie = providers[0]
      ? {
          source: 'provider',
          providerId: providers[0].providerId,
          providerExternalId: providers[0].externalId,
          placementStructure: providers[0].placementStructure,
          name: providers[0].name,
          relationship: null,
          importance: null,
        }
      : { source: 'other', name: 'SYN Mentor', relationship: 'Mentor', importance: 'Weekly visits' };
    await planning('ties', { livingWithResource: true, significantTies: [tie] });
    await planning('narrative', {
      planBeginOn: day(ago(1)),
      history: '<p>SYN: history <script>x()</script><strong>for the presentation</strong>.</p>',
    });
    let v = await stepper();
    expect(sub(v, 'ties').complete).toBe(true);
    expect(sub(v, 'narrative').complete).toBe(true);
    expect(sub(v, 'efforts').complete).toBe(false);
    expect(v.planning.answers.significantTies).toHaveLength(1);
    // The rich text is sanitised on save.
    expect(v.planning.answers.history).toBe('<p>SYN: history <strong>for the presentation</strong>.</p>');
    // Inline notices (D15): the emotional ties one is gone; the reasonable efforts one stays.
    const notices = v.planning.notices.map((n: { key: string }) => n.key);
    expect(notices).toContain('reasonable-efforts');
    expect(notices).not.toContain('emotional-ties');
    // An exception without its date does not complete Adoption efforts (ADP1-36).
    await planning('efforts', { exceptionGranted: true });
    v = await stepper();
    expect(sub(v, 'efforts').complete).toBe(false);
    expect(v.planning.answers.significantTies).toHaveLength(1);
  });

  it('a draft keeps the answers given and says how many are missing (ADP3-13, D14)', async () => {
    const saved = (await disclosure({ ...details, ...allYes(['nonIdentifying']) }, true)).body;
    expect(saved).toMatchObject({ missing: 1, message: 'Saved as a draft; 1 answer missing.' });
    const v = await stepper();
    expect(v.planning.disclosureMissing).toBe(1);
    expect(v.planning.disclosure.documentsList).toBe(details.documentsList);
    const refused = await submit(422);
    expect(refused.body.message).toBe('Answer every item of the disclosure checklist: 1 answer missing.');
  });

  it('the planning validation lists the incomplete sub-steps (ADP3-5)', async () => {
    await disclosure({ ...details, ...allYes() }, true);
    const refused = await submit(422);
    expect(refused.body.message).toBe('Please complete the following sub-steps to proceed: Adoption efforts');
    expect(refused.body.details).toEqual([
      expect.objectContaining({ field: 'efforts', code: 'PLANNING_INCOMPLETE', message: 'Adoption efforts' }),
    ]);
  });

  it('an agency can require the approved applicable child assessment (Q5)', async () => {
    await planning('efforts', { exceptionGranted: true, exceptionGrantedAt: `${day(ago(1))}T09:00` });
    expect(sub(await stepper(), 'efforts').complete).toBe(true);
    await completeTable(2, 1);
    const refused = await submit(422);
    expect(refused.body.message).toBe(
      'Please complete the following sub-steps to proceed: Applicable child assessment',
    );
    await completeTable(3, 0);
  });

  it('submit, then the supervisor approves the whole planning step, which locks it (ADP3-14…ADP3-19)', async () => {
    const sent = (await submit(201)).body;
    expect(sent.message).toBe('Adoption checklist submitted for approval successfully.');
    let v = await stepper();
    expect(v.planning).toMatchObject({
      editable: false,
      decision: null,
      approval: { status: 'submitted', decidedByName: null },
    });
    expect(v.planning.approval.submittedByName).toBeTruthy();
    expect(v.planning.approval.submittedAt).toBeTruthy();
    expect(v.pendingApprovals).toContainEqual(expect.objectContaining({ label: 'Adoption checklist review' }));
    await planning('narrative', { planBeginOn: day(ago(2)) }, 422);
    const sup = await stepper('supervisor');
    expect(sup.planning.decision).toMatchObject({ id: expect.any(String) });
    const inbox = (
      await api()
        .get('/api/v1/work/approvals')
        .set(await as('supervisor'))
        .expect(200)
    ).body.find((a: { kind: string }) => a.kind === 'casework.adoption-disclosure');
    expect(inbox.title).toContain('Adoption checklist review');
    const decided = await decide(api, as, 'casework.adoption-disclosure');
    expect(decided.status).toBe(201);
    v = await stepper();
    expect(v.planning.approval).toMatchObject({ status: 'approved' });
    expect(v.planning.approval.decidedByName).toBeTruthy();
    expect(v.planning.approval.decidedAt).toBeTruthy();
    expect(v.stops.find((x: { key: string }) => x.key === 'adoption-planning').done).toBe(true);
    const locked = await planning('ties', { familyCommitted: true }, 422);
    expect(locked.body.message).toBe('The adoption planning is approved and can no longer be changed.');
    await disclosure({ ...details, ...allYes() }, true, 422);
  });
});
