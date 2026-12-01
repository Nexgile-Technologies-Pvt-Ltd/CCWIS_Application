import type request from 'supertest';
import { expect } from 'vitest';
import { type TestTenant, tenantQuery } from './support.js';

type Api = () => ReturnType<typeof request>;
type As = (user: string) => Promise<{ Authorization: string }>;

/**
 * Increment 166: the inbound `afcars-receipt` adapter. Refused while not enabled; a message that
 * does not match the contract is refused and logged as rejected with none of its body; a valid one
 * is staged and handed to reporting, which records the receipt on the approved run (audited); the
 * same message again returns the first outcome; a different message under the same reference, and
 * a receipt for a run that does not exist, are refused. Synthetic data.
 */
export async function checkInbound(api: Api, as: As, t: TestTenant, runId: string) {
  const partner = await as('partner');
  const post = (reference: string, body: unknown) =>
    api().post('/api/v1/interfaces/inbound/afcars-receipt').set(partner).send({ reference, body });
  const receipt = { runId, receivedOn: '2026-11-01', outcome: 'accepted', reference: 'SYN-CB-ACK-1' };

  await post('SYN-IN-0', receipt).expect(422);
  await api()
    .put('/api/v1/interfaces/adapters/afcars-receipt/config')
    .set(await as('adminOne'))
    .set('If-Match', '0')
    .send({
      enabled: true,
      trigger: 'event',
      everyMinutes: null,
      mappingVersion: 1,
      transport: 'api',
      endpointName: 'syn-partner',
      settings: {},
    })
    .expect(200);

  const bad = await post('SYN-IN-1', { ...receipt, outcome: 'maybe', childName: 'SYN Not Allowed' });
  expect(bad.status).toBe(422);
  expect(bad.body.details.map((d: { field: string }) => d.field).sort()).toEqual(['childName', 'outcome']);
  const [staged] = await tenantQuery<{ status: string; body: unknown; issues: unknown[] }>(
    t.pool,
    t.agencyId,
    `SELECT i.status, i.body, i.issues FROM interfaces.inbound_message i
       JOIN interfaces.exchange_message m ON m.id = i.message_id WHERE m.idempotency_key = 'afcars-receipt:SYN-IN-1'`,
  );
  expect(staged).toMatchObject({ status: 'rejected', body: null });
  expect(staged!.issues).toHaveLength(2);
  await post('SYN-IN-1', { ...receipt, outcome: 'maybe', childName: 'SYN Not Allowed' }).expect(422);

  const ok = (await post('SYN-IN-2', receipt).expect(201)).body;
  expect(ok).toMatchObject({ direction: 'inbound', status: 'handed-off', destinationRef: runId });
  const again = (await post('SYN-IN-2', receipt).expect(201)).body;
  expect(again.id).toBe(ok.id);
  await post('SYN-IN-2', { ...receipt, outcome: 'refused' }).expect(422);

  const audit = await tenantQuery<{ after: Record<string, unknown> }>(
    t.pool,
    t.agencyId,
    `SELECT after FROM audit.audit_event WHERE action = 'reporting.afcars-receipt-recorded' AND entity_id = $1`,
    [runId],
  );
  expect(audit[0]?.after).toMatchObject({ outcome: 'accepted', reference: 'SYN-CB-ACK-1' });
  const events = await tenantQuery(
    t.pool,
    t.agencyId,
    `SELECT id FROM audit.outbox_event WHERE event_name = 'reporting.AfcarsRun.ReceiptRecorded.v1' AND aggregate_id = $1`,
    [runId],
  );
  expect(events).toHaveLength(1);

  const unknown = await post('SYN-IN-3', { ...receipt, runId: '0199c000-0000-7000-8000-000000000166' });
  expect(unknown.status).toBe(404);
  const log = (
    await api()
      .get('/api/v1/interfaces/messages?direction=inbound&status=rejected')
      .set(await as('adminOne'))
      .expect(200)
  ).body;
  const reasons: string[] = log.map((m: { deadLetterReason: string }) => m.deadLetterReason);
  expect(reasons).toHaveLength(2);
  expect(reasons).toContain('message: There is no AFCARS run with this id.');
  expect(reasons.find((r) => r.includes('childName'))).toContain('outcome: One of: accepted, refused.');
}
