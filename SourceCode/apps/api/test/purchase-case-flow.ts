import type request from 'supertest';
import { screenedInNeglectReport } from './removal-flow.js';

type Api = () => ReturnType<typeof request>;
type As = (user: string) => Promise<{ Authorization: string }>;

/**
 * The service case the purchase authorization specs work on (increments 45 and 238): a screened-in
 * report, its investigation accepted, the service connection approved by `supervisor`, and the
 * case assigned to `caseworker`. Synthetic data only.
 */
export async function purchaseServiceCase(
  api: Api,
  as: As,
  caseworkerId: string,
): Promise<{ caseId: string; child: string }> {
  const opened = await screenedInNeglectReport(api, as, caseworkerId);
  const inv = `/api/v1/investigation/cases/${opened.investigationId}`;
  await api()
    .post(`${inv}/transitions/accept`)
    .set(await as('caseworker'))
    .expect(201);
  await api()
    .post(`${inv}/requests`)
    .set(await as('caseworker'))
    .send({ kind: 'service-connection', note: 'SYN: in-home services' })
    .expect(201);
  const [req] = (
    await api()
      .get('/api/v1/work/approvals')
      .set(await as('supervisor'))
      .expect(200)
  ).body.filter((a: { kind: string }) => a.kind === 'investigation.case-request');
  await api()
    .post(`/api/v1/work/approvals/${req.id}/decide`)
    .set(await as('supervisor'))
    .set('If-Match', String(req.version))
    .send({ decision: 'approve', note: 'Synthetic review note' })
    .expect(201);
  const caseId = (
    await api()
      .get(inv)
      .set(await as('caseworker'))
      .expect(200)
  ).body.connectedServiceCase.id as string;
  await api()
    .post(`/api/v1/casework/cases/${caseId}/transitions/assign`)
    .set(await as('supervisor'))
    .send({ workerId: caseworkerId })
    .expect(201);
  return { caseId, child: opened.child };
}

/** A service plan with one goal, objective and action for the child; returns the action id. */
export async function purchasePlanAction(api: Api, as: As, caseId: string, child: string): Promise<string> {
  const plan = (
    await api()
      .post(`/api/v1/casework/cases/${caseId}/plans`)
      .set(await as('caseworker'))
      .send({
        name: 'SYN Family Service Plan',
        startOn: '2026-10-01',
        endOn: '2027-04-30',
        beneficiaryPersonIds: [child],
      })
      .expect(201)
  ).body;
  const add = async (body: object) =>
    (
      await api()
        .post(`/api/v1/casework/plans/${plan.id}/items`)
        .set(await as('caseworker'))
        .send({ status: 'in-progress', ...body }) // Increment 236: plan-item-required v3 needs a status.
        .expect(201)
    ).body.id as string;
  const goal = await add({
    kind: 'goal',
    code: 'safely-at-home',
    status: 'in-progress',
    text: 'SYN: the child stays home safely',
  });
  const objective = await add({ kind: 'objective', parentId: goal, text: 'SYN: safe parenting' });
  return add({
    kind: 'action',
    parentId: objective,
    text: 'SYN: parenting classes',
    responsible: 'Parent',
    beneficiaryPersonIds: [child],
    responsiblePersonId: child,
    startOn: '2026-10-20',
    endOn: '2027-01-20',
  });
}
