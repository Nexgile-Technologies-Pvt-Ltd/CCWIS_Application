import type request from 'supertest';

type Api = () => ReturnType<typeof request>;

/**
 * Increment 235 (spec part B, B10): an answer and an explanation for each of the ten permanency
 * plan questions (casework.permanency-questions v2). Synthetic text only.
 */
export const B10_ANSWERS: Readonly<Record<string, string>> = Object.fromEntries(
  Array.from({ length: 10 }, (_, i) => {
    const n = i + 1;
    const answer = n === 1 || n === 9 ? 'yes' : n === 7 ? 'no' : `SYN: answer to question ${n}.`;
    return [
      [`q${n}`, answer],
      [`q${n}Explanation`, `SYN: explanation for question ${n}.`],
    ];
  }).flat(),
);

/**
 * Saves the ten answers on a draft or returned plan of the case so that a v2 plan can be
 * submitted (with Parent 1, which the draft carries). Reads the plan's version for If-Match.
 */
export async function answerPlanQuestions(
  api: Api,
  headers: Record<string, string>,
  caseId: string,
  planId: string,
): Promise<void> {
  const plans = (await api().get(`/api/v1/casework/cases/${caseId}/permanency`).set(headers).expect(200))
    .body as { id: string; version: number }[];
  const plan = plans.find((p) => p.id === planId);
  if (!plan) throw new Error(`Plan ${planId} is not on case ${caseId}`);
  await api()
    .put(`/api/v1/casework/permanency/${planId}/questions`)
    .set(headers)
    .set('If-Match', String(plan.version))
    .send({ answers: B10_ANSWERS })
    .expect(200);
}
