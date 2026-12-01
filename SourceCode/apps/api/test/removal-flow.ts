import type request from 'supertest';

type Api = () => ReturnType<typeof request>;
type As = (user: string) => Promise<Record<string, string>>;

/**
 * A neglect report about a child and a parent, screened in to an IR investigation assigned to
 * `caseworker`. Returns the people and the screening decision. Synthetic data only.
 */
export async function screenedInNeglectReport(
  api: Api,
  as: As,
  caseworkerId: string,
  familyName?: string,
): Promise<{ child: string; parent: string; investigationId: string }> {
  const { report, child, parent } = await draftNeglectReport(api, as, familyName);
  let view = await api()
    .get(`/api/v1/intake/reports/${report}`)
    .set(await as('intakeWorker'))
    .expect(200);
  // Increment 145: the report goes to a chosen supervisor (CJAMS Supervisor List).
  const supervisor = await api()
    .get('/api/v1/platform/session')
    .set(await as('supervisor'))
    .expect(200);
  await api()
    .post(`/api/v1/intake/reports/${report}/transitions/submit`)
    .set(await as('intakeWorker'))
    .set('If-Match', String(view.body.version))
    .send({ supervisorId: supervisor.body.userId as string })
    .expect(201);
  view = await api()
    .get(`/api/v1/intake/reports/${report}`)
    .set(await as('supervisor'))
    .expect(200);
  const decided = await api()
    .post(`/api/v1/intake/reports/${report}/decision`)
    .set(await as('supervisor'))
    .set('If-Match', String(view.body.version))
    .send({ decision: 'screen-in', workerId: caseworkerId, pathway: 'ir' })
    .expect(201);
  return { child, parent, investigationId: decided.body.investigationId as string };
}

/** A draft neglect report with a child, a parent, a narrative and an allegation, ready to submit. */
export async function draftNeglectReport(
  api: Api,
  as: As,
  /** A second report in the same tenant needs other people (a duplicate person is refused). */
  familyName = 'Removalfield',
): Promise<{ report: string; child: string; parent: string }> {
  const s: Record<string, string> = {};
  const report = (
    await api()
      .post('/api/v1/intake/reports')
      .set(await as('intakeWorker'))
      .send({ channel: 'phone' })
      .expect(201)
  ).body.id as string;
  const person = async (givenName: string, birthDate: string) =>
    (
      await api()
        .post('/api/v1/persons')
        .set(await as('intakeWorker'))
        .send({ givenName, familyName, birthDate })
        .expect(201)
    ).body.id as string;
  s['child'] = await person('Rowan', '2019-03-03');
  s['parent'] = await person('Sasha', '1990-04-04');
  for (const [personId, roles] of [
    [s['child'], ['alleged-victim']],
    [s['parent'], ['alleged-maltreator']],
  ] as const) {
    await api()
      .post(`/api/v1/intake/reports/${report}/participants`)
      .set(await as('intakeWorker'))
      .send({ personRole: 'in-household', personId, roles })
      .expect(201);
  }
  const view = await api()
    .get(`/api/v1/intake/reports/${report}`)
    .set(await as('intakeWorker'))
    .expect(200);
  const id = (pid: string) => view.body.participants.find((p: { personId: string }) => p.personId === pid).id;
  await api()
    .patch(`/api/v1/intake/reports/${report}`)
    .set(await as('intakeWorker'))
    .set('If-Match', String(view.body.version))
    .send({
      incidentLocation: 'SYN family home',
      incidentDate: '2026-10-01',
      reporterRole: 'friend-neighbor',
      narrative: 'SYN narrative: the child was left alone for two days.',
      reporterName: 'SYN Neighbour',
    })
    .expect(200);
  await api()
    .post(`/api/v1/intake/reports/${report}/allegations`)
    .set(await as('intakeWorker'))
    .send({
      victimParticipantId: id(s['child']!),
      maltreatorParticipantId: id(s['parent']!),
      type: 'neglect',
    })
    .expect(201);
  return { report, child: s['child']!, parent: s['parent']! };
}

/** Increment 142 (F4 phase 2): a removal's version from the service case view, sent as If-Match. */
export async function removalVersion(
  api: Api,
  auth: Record<string, string>,
  caseId: string,
  removalId: string,
): Promise<number> {
  const view = (await api().get(`/api/v1/casework/cases/${caseId}`).set(auth).expect(200)).body;
  return view.removals.find((r: { id: string }) => r.id === removalId).version;
}
