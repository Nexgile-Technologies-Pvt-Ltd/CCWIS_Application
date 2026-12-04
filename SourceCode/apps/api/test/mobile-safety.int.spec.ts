import { uuidv7 } from '@ccwis/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { UnitOfWork } from '../src/infrastructure/unit-of-work.js';
import { WorkerSafety } from '../src/modules/mobile/internal/safety.js';
import { SYSTEM_USER_ID } from '../src/modules/platform/platform.api.js';
import { mobileWorld, type MobileTenant } from './mobile-flow.js';
import { tenantQuery } from './support.js';

/**
 * The CCWIS Field mobile app's API, part 4: worker safety (technical documentation §10 C14;
 * MOB-SAFE-01..03, MOB-SEC-11). Visit check-ins and check-outs, the overdue alert to the supervisor
 * (at once for a check-in that arrives late, otherwise by the sweep), positions only during a visit
 * the worker agreed to share, the emergency alert, and what the supervisor may read.
 * Real PostgreSQL with RLS; synthetic data and synthetic coordinates only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

const MIN = 60_000;
const iso = (ms: number) => new Date(ms).toISOString();
const point = (ms: number, latitude = 38.5767, longitude = -92.1735) => ({
  time: iso(ms),
  latitude,
  longitude,
  accuracy: 12.5,
});

describe.skipIf(!url)('Mobile API (CCWIS Field mobile app), part 4: worker safety', () => {
  const w = mobileWorld();
  const { s, as, api, commands, envelope } = w;
  let t: MobileTenant;
  const safetyEnvelope = (type: string, payload: unknown, extra: Record<string, unknown> = {}) =>
    envelope(type, payload, { caseRef: null, ...extra });
  const checkIn = (startMs: number, endMs: number, consent: boolean, id = uuidv7()) =>
    safetyEnvelope(
      'safety.check-in',
      {
        caseKind: 'cps',
        caseId: s['investigation'],
        checkedInAt: iso(startMs),
        expectedEndAt: iso(endMs),
        locationConsent: consent,
      },
      { recordId: id },
    );
  const inbox = async (u: string) =>
    (
      await api()
        .get('/api/v1/notifications?state=all')
        .set(await as(u))
        .expect(200)
    ).body.items as {
      type: string;
      priority: string;
      subject: string;
      body: string;
      recordId: string | null;
    }[];
  const ofType = async (u: string, type: string) => (await inbox(u)).filter((n) => n.type === type);
  const sweep = () =>
    t.app
      .get(UnitOfWork)
      .run({ agencyId: t.agencyId, userId: SYSTEM_USER_ID, correlationId: 'syn-safety-sweep' }, (tx) =>
        t.app.get(WorkerSafety).overdue(tx),
      );

  beforeAll(async () => {
    t = await w.start();
    await w.register();
  });

  afterAll(async () => {
    await w.close();
  });

  it('check-in and check-out: kept with the device id; a second check-out changes nothing; another worker cannot check out', async () => {
    const now = Date.now();
    const cmd = checkIn(now - 5 * MIN, now + 55 * MIN, false);
    const [r] = await commands([cmd]);
    expect(r, JSON.stringify(r)).toMatchObject({
      result: 'applied',
      record: { id: cmd.recordId, version: 0 },
    });
    const out = safetyEnvelope('safety.check-out', { checkedOutAt: iso(now) }, { recordId: cmd.recordId });
    const [o] = await commands([out]);
    expect(o).toMatchObject({ result: 'applied', record: { id: cmd.recordId, version: 1 } });
    const [again] = await commands([{ ...out, commandId: uuidv7() }]);
    expect(again).toMatchObject({ result: 'applied', record: { version: 1 } });
    const [other] = await commands([{ ...out, commandId: uuidv7() }], 'otherWorker');
    expect(other).toMatchObject({ result: 'not-found' });
    const [early] = await commands([
      safetyEnvelope('safety.check-out', { checkedOutAt: iso(now - 60 * MIN) }, { recordId: cmd.recordId }),
    ]);
    expect(early).toMatchObject({ result: 'rejected', error: { details: [{ code: 'BEFORE_START' }] } });
    // A check-in reusing an id, or ending before it starts, is refused.
    const [dup] = await commands([{ ...cmd, commandId: uuidv7() }]);
    expect(dup).toMatchObject({ result: 'rejected', error: { code: 'VALIDATION_FAILED' } });
    const [backwards] = await commands([checkIn(now, now - MIN, false)]);
    expect(backwards).toMatchObject({ result: 'rejected', error: { details: [{ code: 'BEFORE_START' }] } });
    const audit = await tenantQuery<{ action: string; device_id: string }>(
      t.pool,
      t.agencyId,
      `select action, device_id from audit.audit_event where after->>'checkId' = $1 order by seq`,
      [cmd.recordId],
    );
    expect(audit).toEqual([
      { action: 'mobile.safety-checked-in', device_id: w.device },
      { action: 'mobile.safety-checked-out', device_id: w.device },
    ]);
  });

  it('overdue: a check-in that arrives late alerts the supervisor at once; otherwise the sweep does, once', async () => {
    const now = Date.now();
    const late = checkIn(now - 90 * MIN, now - 30 * MIN, false);
    const [r] = await commands([late]);
    expect(r).toMatchObject({ result: 'applied', record: { version: 1 } });
    const [alert] = await ofType('supervisor', 'safety-overdue');
    expect(alert).toMatchObject({
      priority: 'urgent',
      recordId: s['investigation'],
      subject: expect.stringMatching(/^Overdue visit check-out: /),
      body: expect.stringContaining('has not checked out of a visit on'),
    });
    expect(await sweep()).toBe(0);

    // A visit still in time is not alerted; once its end has passed, the sweep alerts it, once.
    const open = checkIn(now - 5 * MIN, now + 60 * MIN, false);
    const closed = checkIn(now - 5 * MIN, now + 60 * MIN, false);
    await commands([open, closed]);
    await commands([
      safetyEnvelope('safety.check-out', { checkedOutAt: iso(now) }, { recordId: closed.recordId }),
    ]);
    expect(await sweep()).toBe(0);
    await tenantQuery(
      t.pool,
      t.agencyId,
      `update mobile.safety_check set expected_end_at = now() - interval '1 minute' where id = any($1::uuid[])`,
      [[open.recordId, closed.recordId]],
    );
    expect(await sweep()).toBe(1);
    expect(await sweep()).toBe(0);
    expect(await ofType('supervisor', 'safety-overdue')).toHaveLength(2);
    // The worker is never told about their own visit; the alert cannot be turned off (mandatory).
    expect(await ofType('caseworker', 'safety-overdue')).toEqual([]);
  });

  it('location: kept only for a visit the worker agreed to share, and only during it', async () => {
    const now = Date.now();
    const shared = checkIn(now - 10 * MIN, now + 50 * MIN, true);
    const notShared = checkIn(now - 10 * MIN, now + 50 * MIN, false);
    await commands([shared, notShared]);
    const track = (checkId: string | undefined, points: object[]) =>
      safetyEnvelope(
        'location.track',
        { reason: 'tracking', activityId: checkId, points },
        { recordId: checkId },
      );
    const [kept] = await commands([
      track(shared.recordId, [point(now - 5 * MIN), point(now - 60 * MIN), point(now)]),
    ]);
    // The point from before the check-in is dropped.
    expect(kept).toMatchObject({ result: 'applied', record: { id: shared.recordId, version: 2 } });
    const [refused] = await commands([track(notShared.recordId, [point(now)])]);
    expect(refused).toMatchObject({ result: 'rejected', error: { details: [{ code: 'NO_CONSENT' }] } });
    const [bad] = await commands([track(shared.recordId, [{ ...point(now), latitude: 123 }])]);
    expect(bad).toMatchObject({ result: 'rejected', error: { code: 'VALIDATION_FAILED' } });

    // The supervisor sees the visit with its last position; each read is audited; nobody else sees it.
    const mine = await api()
      .get('/api/v1/mobile/safety')
      .set(await as('supervisor'))
      .expect(200);
    const visit = mine.body.visits.find((v: { id: string }) => v.id === shared.recordId);
    expect(visit).toMatchObject({
      locationConsent: true,
      caseId: s['investigation'],
      lastPosition: { latitude: 38.5767, longitude: -92.1735 },
    });
    const one = await api()
      .get(`/api/v1/mobile/safety/visits/${shared.recordId}`)
      .set(await as('supervisor'))
      .expect(200);
    expect(one.body.positions).toHaveLength(2);
    await api()
      .get(`/api/v1/mobile/safety/visits/${shared.recordId}`)
      .set(await as('otherWorker'))
      .expect(404);
    const viewed = await tenantQuery<{ n: number }>(
      t.pool,
      t.agencyId,
      `select count(*)::int as n from audit.audit_event where action = 'mobile.safety-location-viewed' and entity_id = $1`,
      [shared.recordId],
    );
    expect(viewed[0]!.n).toBe(2);
    // The row audit never holds a position.
    const rows = await tenantQuery<{ lat: string | null }>(
      t.pool,
      t.agencyId,
      `select after->>'latitude' as lat from audit.row_change where table_name like '%safety_location'`,
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(new Set(rows.map((r) => r.lat))).toEqual(new Set(['***']));
  });

  it('emergency: the supervisor is told once; later commands add positions; without a visit it goes to the usual supervisor', async () => {
    const now = Date.now();
    const visit = checkIn(now - 10 * MIN, now + 50 * MIN, false);
    await commands([visit]);
    const id = uuidv7();
    const raise = (points: object[]) =>
      safetyEnvelope(
        'location.track',
        { reason: 'emergency', emergencyId: id, activityId: visit.recordId, called: '911', points },
        { recordId: id },
      );
    const [first] = await commands([raise([point(now)])]);
    expect(first, JSON.stringify(first)).toMatchObject({ result: 'applied', record: { id, version: 1 } });
    const [more] = await commands([raise([point(now + MIN, 38.58)])]);
    expect(more).toMatchObject({ result: 'applied', record: { id, version: 2 } });
    const alerts = await ofType('supervisor', 'safety-emergency');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      priority: 'urgent',
      recordId: s['investigation'],
      body: expect.stringContaining('used the emergency control in CCWIS Field at'),
    });
    expect(alerts[0]!.body).toContain('and called 911');
    const read = await api()
      .get(`/api/v1/mobile/safety/emergencies/${id}`)
      .set(await as('supervisor'))
      .expect(200);
    expect(read.body).toMatchObject({ id, called: '911', activityId: visit.recordId });
    expect(read.body.positions).toHaveLength(2);

    // No visit in progress, no position: the supervisor of the worker's cases is still told.
    const lone = uuidv7();
    const [r] = await commands([
      safetyEnvelope(
        'location.track',
        { reason: 'emergency', emergencyId: lone, activityId: null, called: null, points: [] },
        { recordId: lone },
      ),
    ]);
    expect(r).toMatchObject({ result: 'applied', record: { id: lone, version: 0 } });
    const all = await ofType('supervisor', 'safety-emergency');
    expect(all).toHaveLength(2);
    expect(all.find((a) => a.recordId === null)?.body).not.toContain('called');
    // A record id that is not the emergency's is refused.
    const [mismatch] = await commands([
      safetyEnvelope(
        'location.track',
        { reason: 'emergency', emergencyId: uuidv7(), points: [] },
        { recordId: uuidv7() },
      ),
    ]);
    expect(mismatch).toMatchObject({ result: 'rejected' });
  });
});
