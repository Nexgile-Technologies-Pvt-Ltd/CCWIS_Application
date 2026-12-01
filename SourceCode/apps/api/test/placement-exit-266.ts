import type request from 'supertest';
import { expect } from 'vitest';
import { ago, decide } from './oohc-flow.js';
import { tenantQuery, type TestTenant } from './support.js';

type Api = () => ReturnType<typeof request>;
type As = (user: string) => Promise<Record<string, string>>;

/**
 * Increment 266 (GAP2-31, GAP4-26, GAP4-27; ADP4-11 to ADP4-18): the Exit form's options, a reason
 * the exit type does not offer, then a permanent exit with luggage and the least restrictive
 * explanation: sending leaves the child's out-of-home program assignment open; the supervisor's
 * approval ends it on the exit date ("exited-care"), audited. The caller checks the removal.
 */
export async function permanentExitEndsProgram(
  api: Api,
  as: As,
  t: TestTenant,
  ids: { placement: string; child: string; caseId: string },
): Promise<void> {
  const url = `/api/v1/casework/placements/${ids.placement}`;
  const options = (
    await api()
      .get(`${url}/exit-options`)
      .set(await as('caseworker'))
      .expect(200)
  ).body;
  expect(options.types.map((x: { key: string }) => x.key)).toEqual([
    'change-of-placement',
    'change-of-structure',
    'permanently-leaving',
  ]);
  expect(options.types[2]).toMatchObject({ endsRemoval: true, confirm: true });
  expect(options.types[2].reasons).toEqual(
    expect.arrayContaining(['custody-guardianship-relative', 'adoption-non-relative', 'reunification']),
  );
  expect(options.types[2].reasons).not.toContain('child-needs');
  expect(options).toMatchObject({ agreementStartOn: null, earliestOn: expect.stringMatching(/^\d{4}-/) });
  expect(options.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  const send = async (body: object, status: number) =>
    api()
      .post(`${url}/transitions/request-exit`)
      .set(await as('caseworker'))
      .send(body)
      .expect(status);
  const now = ago(0);
  const notOffered = await send(
    { exitAt: now, exitType: 'change-of-structure', exitReason: 'child-needs' },
    422,
  );
  expect(notOffered.body.details[0].code).toBe('NOT_FOR_EXIT_TYPE');
  const ooh = () =>
    tenantQuery<{ end_on: string | null; end_reason: string | null }>(
      t.pool,
      t.agencyId,
      `SELECT to_char(end_on, 'YYYY-MM-DD') AS end_on, end_reason FROM person.program_assignment
       WHERE person_id = $1 AND record_id = $2 AND program_area = 'out-of-home' AND deleted_at IS NULL`,
      [ids.child, ids.caseId],
    );
  const exit = {
    exitAt: now,
    exitType: 'permanently-leaving',
    exitReason: 'adoption-non-relative',
    luggage: { had: 'yes', comments: 'SYN: two bags' },
    justification: 'SYN: pre-adoptive home',
  };
  await send(exit, 201);
  // Sending does not end the out-of-home program assignment; approval does.
  expect(await ooh()).toEqual([{ end_on: null, end_reason: null }]);
  const review = (
    await api()
      .get(`${url}/review`)
      .set(await as('supervisor'))
      .expect(200)
  ).body;
  expect(review.exit).toMatchObject({
    type: 'permanently-leaving',
    luggage: exit.luggage,
    justification: exit.justification,
  });
  expect((await decide(api, as, 'casework.placement-exit')).status).toBe(201);
  expect(await ooh()).toEqual([{ end_on: options.today, end_reason: 'exited-care' }]);
  const [audited] = await tenantQuery<{ n: number }>(
    t.pool,
    t.agencyId,
    `SELECT count(*)::int AS n FROM audit.audit_event WHERE action = 'casework.removal-program-ended'`,
  );
  expect(audited!.n).toBe(1);
}
