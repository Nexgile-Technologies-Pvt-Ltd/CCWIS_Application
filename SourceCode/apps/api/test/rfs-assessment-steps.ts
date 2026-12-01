import { PRODUCT_DEFAULTS } from '@ccwis/model';
import { expect } from 'vitest';
import { staleThenCurrent } from './if-match-steps.js';
import { ok, type RfsSteps } from './rfs-steps-base.js';

/**
 * Increment 124 (CJAMS In-Home Services assessments): the SAFE-C is due 7 working days after the case
 * start; the worker saves a draft, completes it and sends it to a chosen supervisor, who returns it
 * with a note; the worker changes it and sends it again, and the supervisor approves. Synthetic data.
 */
export async function cjamsAssessmentDraftAndReturn(
  { t, s, caseUrl, api, as, caseView }: RfsSteps,
  answers: Record<string, unknown>,
): Promise<void> {
  let view = await caseView('caseworker');
  const due = view.assessments.due.find(
    (d: { template: string; childPersonId: string | null }) =>
      d.template === 'safe-c' && d.childPersonId === s['child'],
  );
  expect(due?.dueOn).toBe(workingDaysAfter(view.serviceStartOn, 7));

  const draft = await api()
    .post(`${caseUrl}/assessments`)
    .set(await as('caseworker'))
    .send({
      template: 'safe-c',
      childPersonId: s['child'],
      answers: { initiatedOn: '2026-10-16T09:00' },
      draft: true,
    })
    .expect(ok(201));
  const id = draft.body.id as string;
  view = await caseView('caseworker');
  expect(view.assessments.items.find((i: { id: string }) => i.id === id)).toMatchObject({
    status: 'draft',
    submittedAt: null,
    result: null,
    answers: { initiatedOn: '2026-10-16T09:00' },
  });
  // A draft still due; an incomplete draft cannot be sent; a wrong answer is refused even in a draft.
  expect(view.assessments.due).toContainEqual(expect.objectContaining({ template: 'safe-c' }));
  const url = caseUrl.replace(/cases\/[^/]+$/, `assessments/${id}`);
  await api()
    .post(`${url}/submit`)
    .set(await as('caseworker'))
    .send({})
    .expect(ok(422));
  // Each PUT names the assessment's version, read from the case view.
  const assessmentVersion = async () =>
    (await caseView('caseworker')).assessments.items.find((i: { id: string }) => i.id === id)
      .version as number;
  const drafted = await assessmentVersion();
  await api()
    .put(url)
    .set(await as('caseworker'))
    .set('If-Match', String(drafted))
    .send({ answers: { ...answers, d1: 'not-an-answer' } })
    .expect(ok(422));
  await api()
    .put(url)
    .set(await as('caseworker'))
    .set('If-Match', String(drafted))
    .send({ answers })
    .expect(ok(200));
  await api()
    .post(`${url}/submit`)
    .set(await as('caseworker'))
    .send({ supervisorId: t.users['otherWorker']!.id })
    .expect(ok(422));
  await api()
    .post(`${url}/submit`)
    .set(await as('caseworker'))
    .send({ supervisorId: t.users['supervisor']!.id })
    .expect(ok(201));
  const submitted = await assessmentVersion();
  await api()
    .put(url)
    .set(await as('caseworker'))
    .set('If-Match', String(submitted))
    .send({ answers })
    .expect(ok(422));

  const decide = async (decision: 'approve' | 'return', note: string) => {
    const queue = await api()
      .get('/api/v1/work/approvals')
      .set(await as('supervisor'))
      .expect(200);
    const item = queue.body.find(
      (a: { kind: string; subjectId?: string; link: string }) =>
        a.kind === 'casework.assessment' && a.link.includes(s['case']!),
    );
    expect(item).toMatchObject({ assignedTo: t.users['supervisor']!.id });
    await api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as('supervisor'))
      .set('If-Match', String(item.version))
      .send({ decision, note })
      .expect(ok(201));
  };
  await decide('return', 'SYN: record who was present.');
  view = await caseView('caseworker');
  expect(view.assessments.items.find((i: { id: string }) => i.id === id)).toMatchObject({
    status: 'returned',
    decisionNote: 'SYN: record who was present.',
  });
  // Increment 132 (F4 phase 1): the returned assessment's version, sent as If-Match.
  const returned = view.assessments.items.find((i: { id: string }) => i.id === id);
  await staleThenCurrent(api, await as('caseworker'), url, { answers }, returned.version);
  await api()
    .post(`${url}/submit`)
    .set(await as('caseworker'))
    .send({})
    .expect(ok(201));
  await decideAny(api, as, s, 'approve');
  view = await caseView('caseworker');
  expect(view.assessments.items.find((i: { id: string }) => i.id === id)).toMatchObject({
    status: 'approved',
  });
  expect(view.assessments.due).not.toContainEqual(
    expect.objectContaining({ template: 'safe-c', childPersonId: s['child'] }),
  );
}

/** Decides the case's pending assessment, whoever it is assigned to. */
async function decideAny(
  api: RfsSteps['api'],
  as: RfsSteps['as'],
  s: Record<string, string>,
  decision: 'approve' | 'return',
): Promise<void> {
  const queue = await api()
    .get('/api/v1/work/approvals')
    .set(await as('supervisor'))
    .expect(200);
  const item = queue.body.find(
    (a: { kind: string; link: string }) => a.kind === 'casework.assessment' && a.link.includes(s['case']!),
  );
  await api()
    .post(`/api/v1/work/approvals/${item.id}/decide`)
    .set(await as('supervisor'))
    .set('If-Match', String(item.version))
    .send({ decision, note: 'Synthetic review note' })
    .expect(ok(201));
}

/** The product-default agency holidays (increment 130), which the server skips as the test tenant does. */
const HOLIDAYS = new Set(
  (PRODUCT_DEFAULTS.codeTables.find((t) => t.key === 'agency-holiday')?.values ?? []).map((v) => v.key),
);

/** Working days after a yyyy-mm-dd day: weekdays that are not agency holidays. */
function workingDaysAfter(day: string, days: number): string {
  let at = new Date(`${day}T12:00:00Z`);
  for (let left = days; left > 0;) {
    at = new Date(at.getTime() + 86_400_000);
    const weekday = at.getUTCDay() !== 0 && at.getUTCDay() !== 6;
    if (weekday && !HOLIDAYS.has(at.toISOString().slice(0, 10))) left -= 1;
  }
  return at.toISOString().slice(0, 10);
}

/**
 * Increment 125 (CJAMS service case Relationship tab and Decision history): the family worker
 * records what the parent is to the child; the case lists its approvals, newest first.
 */
export async function cjamsRelationshipsAndDecisions({ s, caseUrl, api, as, caseView }: RfsSteps) {
  const rel = async (who: string, body: object, expected: number) =>
    api()
      .post(`${caseUrl}/relationships`)
      .set(await as(who))
      .send(body)
      .expect(ok(expected));
  const body = {
    personAId: s['parent'],
    personBId: s['child'],
    type: 'biological-parent',
    isCaregiver: true,
  };
  await rel('otherWorker', body, 403);
  await rel('caseworker', { ...body, type: 'not-a-type' }, 422);
  await rel('caseworker', { ...body, personBId: s['parent'] }, 422);
  await rel('caseworker', body, 201);
  const view = await caseView('caseworker');
  expect(view.relationships).toContainEqual(
    expect.objectContaining({ personAId: s['parent'], personBId: s['child'], isCaregiver: true }),
  );
  expect(view.decisions.length).toBeGreaterThan(0);
  expect(view.decisions[0]).toEqual(
    expect.objectContaining({ title: expect.any(String), submittedByName: expect.any(String) }),
  );
  expect(view.decisions.map((d: { kind: string }) => d.kind)).toEqual(
    expect.arrayContaining(['casework.service-plan', 'casework.assessment']),
  );
}
