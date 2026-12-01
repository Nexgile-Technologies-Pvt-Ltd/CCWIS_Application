import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN_GRANTS, overrideRule } from './config-override.js';
import { ago, approvedPlacement, approvedRemoval, decide, openCase } from './oohc-flow.js';
import { answerPlanQuestions } from './permanency-b10.js';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 280 (ADP1-13, ADP1-30…ADP1-34, ADP2-32, ADP2-33, ADP3-22, ADP4-21, ADP4-33): the adoption
 * planning page. The stops in the video's order with the step-order guards; the TPR recommendation
 * refused until the four starred items hold and the reason is chosen, then read-only; the unknown
 * parent added for the TPR stop; the product's extra adoption steps as agency settings (Q12).
 * Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');
type T = TestTenant & { users: Record<string, SyntheticUser> };
const day = (iso: string) => iso.slice(0, 10);
type Stop = { key: string; label: string; done: boolean; locked: boolean; waitingFor: string[] };

describe.skipIf(!url)('Increment 280: adoption planning page and the TPR stops', () => {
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
  const stop = (v: { stops: Stop[] }, key: string) => v.stops.find((x) => x.key === key)!;
  const recommend = async (answers: object, status: number) =>
    api()
      .post(`/api/v1/casework/adoptions/${s['adoption']}/tpr-recommendation`)
      .set(await as('caseworker'))
      .send({ answers })
      .expect(status);
  const court = async (path: string, body: object, status = 201) =>
    api()
      .post(`/api/v1/court/${path}`)
      .set(await as('caseworker'))
      .send(body)
      .expect(status);
  const planning = async (answers: object, status: number) => {
    const list = (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}/adoptions`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    return api()
      .put(`/api/v1/casework/adoptions/${s['adoption']}/planning`)
      .set(await as('caseworker'))
      .set('If-Match', String(list[0].version))
      .send({ answers })
      .expect(status);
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
    const opened = await openCase(api, as, t.users, 'Stepfield');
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

  it('six stops in the video order; the later stops wait for the TPR recommendation', async () => {
    const v = await stepper();
    expect(v.stops.map((x: Stop) => x.label)).toEqual([
      'TPR recommendation',
      'Legal custody',
      'Termination of parental rights',
      'Adoption planning',
      'Adoption subsidy',
      'Break the link',
    ]);
    expect(stop(v, 'tpr-recommendation')).toMatchObject({ done: false, locked: false });
    expect(stop(v, 'adoption-planning')).toMatchObject({ locked: true, waitingFor: ['TPR recommendation'] });
    // Increment 282 (stop order v3): break the link also waits for the adoption subsidy.
    expect(stop(v, 'break-the-link')).toMatchObject({
      locked: true,
      waitingFor: ['Adoption planning', 'Adoption subsidy'],
    });
    expect(v.canWork).toBe(true);
    expect(v.tprRecommendation).toMatchObject({ saved: false, answers: null });
    const met = Object.fromEntries(
      v.tprRecommendation.items.map((i: { key: string; met: boolean }) => [i.key, i.met]),
    );
    expect(met).toEqual({
      'tpr-order': false,
      'tpr-petition': false,
      hearing: false,
      'primary-adoption': true,
    });
    // The rail: the foster home is not the pre-adoptive home; the extra steps are on (Q12).
    expect(v.placement).toMatchObject({ preAdoptive: false });
    expect(v.extraSteps.every((x: { on: boolean }) => x.on)).toBe(true);
    expect(v.parents).toEqual([
      expect.objectContaining({ personId: s['parent'], unknown: false, rights: null }),
    ]);
    // The supervisor reads the page; only the family worker works in it.
    expect((await stepper('supervisor')).canWork).toBe(false);
  });

  it('the recommendation is refused until the starred items hold and the reason is chosen (ADP1-30)', async () => {
    const refused = await recommend({ parentUnknown: true }, 422);
    expect(refused.body.details.map((d: { message: string }) => d.message)).toEqual([
      'Please update Court order of TPR for parents',
      'Please update Petition for TPR sent to court',
      'Please update Court hearing occurs',
      'Please enter Reason for Recommendation',
    ]);
    // Step-order guards: the planning sub-steps and the unknown parent wait for the recommendation.
    const locked = await planning({ planBeginOn: day(ago(1)), history: 'SYN: history.' }, 422);
    expect(JSON.stringify(locked.body)).toContain('Complete the tpr recommendation first.');
    await api()
      .post(`/api/v1/casework/adoptions/${s['adoption']}/unknown-parent`)
      .set(await as('caseworker'))
      .expect(422);
  });

  it('after the TPR petition, hearing and order the recommendation saves once, then is read-only', async () => {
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
    await court(`cases/${s['case']}/parental-rights`, {
      childPersonId: s['child'],
      parentPersonId: s['parent'],
      decision: 'granted',
      status: 'terminated',
      effectiveOn: day(ago(3)),
      details: { contested: 'no', petitionOn: day(ago(13)), decisionOn: day(ago(3)) },
    });
    let v = await stepper();
    expect(v.tprRecommendation.items.every((i: { met: boolean }) => i.met)).toBe(true);
    const saved = await recommend({ parentUnknown: true, recommendationReason: 'neglect' }, 201);
    expect(saved.body.message).toBe('TPR recommended successfully.');
    const again = await recommend({ parentUnknown: false, recommendationReason: 'neglect' }, 422);
    expect(again.body.message).toBe('The TPR recommendation is saved and can no longer be changed.');
    v = await stepper();
    expect(v.tprRecommendation).toMatchObject({
      saved: true,
      answers: { parentUnknown: true, recommendationReason: 'neglect' },
    });
    expect(v.tprRecommendation.savedByName).toBeTruthy();
    expect(stop(v, 'tpr-recommendation').done).toBe(true);
    expect(stop(v, 'adoption-planning').locked).toBe(false);
    // The only parent's rights ended: the child is legally free.
    expect(stop(v, 'termination-of-parental-rights').done).toBe(true);
    expect(v).toMatchObject({ legallyFree: true, legallyFreeOn: day(ago(3)) });
  });

  it('the unknown parent joins the case for the TPR stop, once (ADP1-33)', async () => {
    const added = (
      await api()
        .post(`/api/v1/casework/adoptions/${s['adoption']}/unknown-parent`)
        .set(await as('caseworker'))
        .expect(201)
    ).body;
    const twice = await api()
      .post(`/api/v1/casework/adoptions/${s['adoption']}/unknown-parent`)
      .set(await as('caseworker'))
      .expect(422);
    expect(twice.body.message).toBe('The unknown parent is already on the case.');
    let v = await stepper();
    expect(v.unknownParentPersonId).toBe(added.personId);
    expect(v.parents).toContainEqual(
      expect.objectContaining({
        personId: added.personId,
        name: 'Unknown parent',
        unknown: true,
        rights: null,
      }),
    );
    // A parent without a TPR record: the child is no longer legally free.
    expect(v.legallyFree).toBe(false);
    expect(stop(v, 'termination-of-parental-rights').done).toBe(false);
    const courtView = (
      await api()
        .get(`/api/v1/court/cases/${s['case']}`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    expect(courtView.parents.map((p: { name: string }) => p.name)).toContain('Unknown parent');
    await court(`cases/${s['case']}/parental-rights`, {
      childPersonId: s['child'],
      parentPersonId: added.personId,
      decision: 'granted',
      status: 'terminated',
      effectiveOn: day(ago(2)),
      details: {
        contested: 'no',
        petitionOn: day(ago(13)),
        decisionOn: day(ago(2)),
        relationship: 'biological-father',
      },
    });
    v = await stepper();
    expect(v).toMatchObject({ legallyFree: true, legallyFreeOn: day(ago(2)) });
  });

  it('the planning sub-steps save once the TPR recommendation is saved (form v2)', async () => {
    await planning(
      {
        effortsWithoutAssistance: true,
        effortsWithoutSubsidy: [{ effortOn: day(ago(3)), type: 'SYN: exchange listing', notes: null }],
        planBeginOn: day(ago(3)),
        history: 'SYN: history for the presentation.',
      },
      200,
    );
  });

  it("the product's extra adoption steps are agency settings (Q12)", async () => {
    await overrideRule(api, as, ['adminOne', 'adminTwo'], {
      key: 'casework.adoption-requirements',
      payload: {
        key: 'casework.adoption-requirements',
        version: 4,
        hitPolicy: 'UNIQUE',
        inputs: ['requirement'],
        outputs: ['value'],
        rules: [
          { id: 'supervision', when: [{ eq: 'supervision-days' }], then: { value: 180 } },
          { id: 'visits', when: [{ eq: 'post-placement-visits' }], then: { value: 3 } },
          { id: 'ends-removal', when: [{ eq: 'finalisation-ends-removal' }], then: { value: 0 } },
          { id: 'step-home-study', when: [{ eq: 'step-home-study' }], then: { value: 0 } },
        ],
      },
    });
    const v = await stepper();
    expect(v.extraSteps.find((x: { key: string }) => x.key === 'step-home-study').on).toBe(false);
    // A step without a row stays on.
    expect(v.extraSteps.find((x: { key: string }) => x.key === 'step-diligent-search').on).toBe(true);
    const a = (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}/adoptions`)
        .set(await as('caseworker'))
        .expect(200)
    ).body[0];
    expect(a.checks.match.find((c: { key: string }) => c.key === 'home-study')).toMatchObject({
      met: true,
      detail: 'Not required by the agency',
    });
    expect(a.checks.match.find((c: { key: string }) => c.key === 'diligent-search').met).toBe(false);
  });
});
