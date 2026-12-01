import { expect } from 'vitest';
import { ok, type RfsSteps } from './rfs-steps-base.js';

const REASON = 'SYN: the school asked for help after an exclusion.';

/**
 * Increment 156 (CJAMS Service Agreement tab, v3 35m40s–37m20s): Family Member is required,
 * collaterals and the case associate are checked, every agreement is listed with its approved date,
 * and the approval inbox shows the CJAMS case columns. Runs after the first agreement is approved.
 */
export async function cjamsAgreementGrid({ t, s, caseUrl, api, as, approve, caseView }: RfsSteps) {
  // A new agreement after the approved one: If-Match names the approved one's version.
  const approved = (await caseView('caseworker')).agreement.version as number;
  const put = async (body: Record<string, unknown>, expected: number) =>
    api()
      .put(`${caseUrl}/agreement`)
      .set(await as('caseworker'))
      .set('If-Match', String(approved))
      .send({ agreementOn: '2026-11-01', signatureObtained: false, reason: REASON, ...body })
      .expect(ok(expected));
  await put({ familyMemberIds: [] }, 422); // CJAMS "Family Member*"
  await put({ familyMemberIds: [s['parent']], collateralIds: [t.users['caseworker']!.id] }, 422);
  await put({ familyMemberIds: [s['parent']], caseAssociateId: t.users['intakeWorker']!.id }, 422);
  await put(
    {
      familyMemberIds: [s['parent']],
      collateralIds: [s['child']],
      caseAssociateId: t.users['caseworker']!.id,
    },
    200,
  );
  let view = await caseView('caseworker');
  expect(view.agreements).toHaveLength(2);
  expect(view.agreements[0]).toMatchObject({
    status: 'draft',
    collateralIds: [s['child']],
    caseAssociateId: t.users['caseworker']!.id,
    caseAssociateName: expect.any(String),
    workerName: expect.any(String),
    approvedOn: null,
  });
  expect(view.agreements[1]).toMatchObject({ status: 'approved', approvedOn: expect.any(String) });
  await api()
    .post(`${caseUrl}/agreement/submit`)
    .set(await as('caseworker'))
    .send({ supervisorId: t.users['supervisor']!.id })
    .expect(ok(201));
  // CJAMS CASE PENDING APPROVAL columns (v3 45m50s).
  const pending = await api()
    .get('/api/v1/work/approvals')
    .set(await as('supervisor'))
    .expect(200);
  const row = pending.body.find(
    (r: { kind: string; link: string }) =>
      r.kind === 'casework.service-agreement' && r.link.includes(s['case']!),
  );
  expect(row.columns).toMatchObject({
    caseNumber: view.caseNumber,
    receivedAt: view.openedAt,
    serviceType: expect.any(String),
  });
  expect(row.columns.intakeNumber).toEqual(expect.any(String));
  expect((await approve('casework.service-agreement')).status).toBe(201);
  view = await caseView('caseworker');
  expect(view.agreements[0]).toMatchObject({ status: 'approved', approvedOn: expect.any(String) });
}

/**
 * Increment 156 (CJAMS DECISION tab, v3 45m00s–46m24s): Status* and Decision* required, Review
 * Comments optional; the case reads "Open" while the supervisor reviews; the supervisor it went to
 * decides from the case (Denied keeps it open, Approve closes it); "Closed On" is set.
 */
export async function cjamsClosureDecision({ t, caseUrl, api, as, caseView }: RfsSteps) {
  const request = async (body: Record<string, unknown>, expected: number) =>
    api()
      .post(`${caseUrl}/transitions/request-closure`)
      .set(await as('caseworker'))
      .send(body)
      .expect(ok(expected));
  await request({ decision: 'close-case' }, 422); // no Status
  await request({ status: 'closed' }, 422); // no Decision
  await request({ status: 'not-a-status', decision: 'close-case' }, 422);
  await request({ status: 'closed', decision: 'not-a-decision' }, 422);
  await request({ status: 'closed', decision: 'close-case', supervisorId: t.users['caseworker']!.id }, 422);
  const supervisorId = t.users['supervisor']!.id;
  const comments = 'SYN: the family worked well with the worker.';
  await request({ status: 'closed', decision: 'close-case', supervisorId, comments }, 201);

  let worker = await caseView('caseworker');
  expect(worker).toMatchObject({ status: 'closure-requested', statusLabel: 'Open', closureApproval: null });
  const row = worker.decisions.find((d: { kind: string }) => d.kind === 'casework.closure');
  expect(row).toMatchObject({
    status: 'pending',
    details: { status: 'closed', recommendation: 'close-case', comments },
    submittedByRoles: expect.any(Array),
  });
  let sup = await caseView('supervisor');
  expect(sup.closureApproval).toMatchObject({ id: row.id, version: expect.any(Number) });
  const decide = async (decision: string, note?: string) =>
    api()
      .post(`/api/v1/work/approvals/${sup.closureApproval.id}/decide`)
      .set(await as('supervisor'))
      .set('If-Match', String(sup.closureApproval.version))
      .send({ decision, ...(note ? { note } : {}) });
  // Denied: the product needs a note saying what to change; the case stays open.
  expect((await decide('return')).status).toBe(422);
  expect((await decide('return', 'SYN: record the last home visit first.')).status).toBe(201);
  worker = await caseView('caseworker');
  expect(worker).toMatchObject({ status: 'open', closedAt: null });
  expect(worker.decisions.find((d: { id: string }) => d.id === row.id).status).toBe('returned');

  await request({ status: 'closed', decision: 'close-case', supervisorId }, 201);
  sup = await caseView('supervisor');
  expect((await decide('approve')).status).toBe(201);
  const closed = await caseView('supervisor');
  expect(closed).toMatchObject({ status: 'closed', statusLabel: 'Closed', closureDecision: 'close-case' });
  expect(closed.closedAt).toBeTruthy();
  expect(closed.availableActions).toContain('reopen');
}
