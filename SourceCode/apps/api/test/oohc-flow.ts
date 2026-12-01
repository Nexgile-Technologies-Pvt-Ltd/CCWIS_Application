import { localWeekdayHour } from '../src/modules/casework/internal/removal-rules.js';
import type request from 'supertest';
import { expect } from 'vitest';
import { screenedInNeglectReport } from './removal-flow.js';
import { tenantQuery, type TestTenant } from './support.js';

type Api = () => ReturnType<typeof request>;
type As = (user: string) => Promise<Record<string, string>>;

/** Increments 176–178: shared steps of the out-of-home care specs. Synthetic data only. */
export const DAY = 24 * 3600 * 1000;
export const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
export const KIN_REASON = 'SYN: the relative home keeps the child with family and school.';

/** Decides the first pending approval of a kind, as `who` (the after-hours rule picks the director). */
export async function decide(
  api: Api,
  as: As,
  kind: string,
  decision: 'approve' | 'return' = 'approve',
  /** Empty: the supervisor, or the director for a removal outside office hours (Q8-5). */
  who = '',
) {
  const officeHours = (() => {
    const { weekday, hour } = localWeekdayHour(new Date(Date.now()), 'America/Chicago');
    return weekday <= 5 && hour >= 8 && hour <= 16;
  })();
  const approver = who || (kind === 'casework.removal' && !officeHours ? 'director' : 'supervisor');
  const list = await api()
    .get('/api/v1/work/approvals')
    .set(await as(approver))
    .expect(200);
  const item = list.body.find((a: { kind: string }) => a.kind === kind);
  expect(item, `pending ${kind}`).toBeTruthy();
  return api()
    .post(`/api/v1/work/approvals/${item.id}/decide`)
    .set(await as(approver))
    .set('If-Match', String(item.version))
    .send({ decision, note: 'Synthetic review note' });
}

/** A screened-in report whose service connection is approved and assigned to `caseworker`. */
export async function openCase(
  api: Api,
  as: As,
  users: Record<string, { id: string }>,
  familyName?: string,
): Promise<{ caseId: string; child: string; parent: string }> {
  const opened = await screenedInNeglectReport(api, as, users['caseworker']!.id, familyName);
  const investigation = `/api/v1/investigation/cases/${opened.investigationId}`;
  await api()
    .post(`${investigation}/transitions/accept`)
    .set(await as('caseworker'))
    .expect(201);
  await api()
    .post(`${investigation}/requests`)
    .set(await as('caseworker'))
    .send({ kind: 'service-connection', note: 'SYN: the child cannot stay home safely' })
    .expect(201);
  expect((await decide(api, as, 'investigation.case-request')).status).toBe(201);
  const inv = await api()
    .get(investigation)
    .set(await as('caseworker'))
    .expect(200);
  const caseId = inv.body.connectedServiceCase.id as string;
  await api()
    .post(`/api/v1/casework/cases/${caseId}/transitions/assign`)
    .set(await as('supervisor'))
    .send({ workerId: users['caseworker']!.id })
    .expect(201);
  return { caseId, child: opened.child, parent: opened.parent };
}

export const caseView = async (api: Api, as: As, caseId: string, who = 'caseworker') =>
  (
    await api()
      .get(`/api/v1/casework/cases/${caseId}`)
      .set(await as(who))
      .expect(200)
  ).body;

/** A removal recorded with legacy reasons, sent and approved: the child is in care. */
export async function approvedRemoval(
  api: Api,
  as: As,
  caseId: string,
  child: string,
  extra: Record<string, unknown> = {},
): Promise<string> {
  const removal = (
    await api()
      .post(`/api/v1/casework/cases/${caseId}/removals`)
      .set(await as('caseworker'))
      .send({
        childPersonId: child,
        removedAt: ago(10),
        manner: 'court-ordered',
        reasons: ['neglect'],
        legalCustody: 'agency',
        circumstances: 'SYN: removed after the child was found alone at home.',
        noUnsafeReason: 'SYN: police removal at night before the safety assessment.',
        ...extra,
      })
      .expect(201)
  ).body.id as string;
  await api()
    .post(`/api/v1/casework/removals/${removal}/transitions/submit`)
    .set(await as('caseworker'))
    .expect(201);
  expect((await decide(api, as, 'casework.removal')).status).toBe(201);
  return removal;
}

/** Increment 176: a placement exit sent and approved by the supervisor. */
export async function exitPlacement(
  api: Api,
  as: As,
  placementId: string,
  body: { exitAt: string; exitType: string; exitReason: string; comments?: string },
): Promise<void> {
  await api()
    .post('/api/v1/casework/placements/' + placementId + '/transitions/request-exit')
    .set(await as('caseworker'))
    .send(body)
    .expect(201);
  expect((await decide(api, as, 'casework.placement-exit')).status).toBe(201);
}

/**
 * Increment 265 (GAP1-31, ADP1-3): a synthetic foster home places the child and the supervisor (or
 * `who`) approves it; a permanency plan needs this placement. The foster home is added to the
 * tenant on first use. Returns the placement id.
 */
export async function approvedPlacement(
  t: TestTenant,
  api: Api,
  as: As,
  removalId: string,
  startAt: string,
  who = '',
): Promise<string> {
  const home = 'SYN Foster Home Rowan';
  const find = async () =>
    (
      (
        await api()
          .get('/api/v1/provider/providers')
          .set(await as('caseworker'))
          .expect(200)
      ).body as {
        id: string;
        name: string;
      }[]
    ).find((p) => p.name === home);
  let provider = await find();
  if (!provider) {
    await tenantQuery(
      t.pool,
      t.agencyId,
      `INSERT INTO provider.provider_ref (id, agency_id, external_id, name, type, licence_status, capacity, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, 'SYN-PRV-265', 'SYN Foster Home Rowan', 'foster-home', 'licensed', 2, $2, $2)`,
      [t.agencyId, t.agencyId],
    );
    provider = await find();
  }
  const placement = (
    await api()
      .post(`/api/v1/casework/removals/${removalId}/placements`)
      .set(await as('caseworker'))
      .send({
        providerId: provider!.id,
        setting: 'foster-family-non-relative',
        startAt,
        justification: 'SYN: no relative available on the night of removal.',
      })
      .expect(201)
  ).body.id as string;
  expect((await decide(api, as, 'casework.placement', 'approve', who)).status).toBe(201);
  return placement;
}
