import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { UnitOfWork } from '../src/infrastructure/unit-of-work.js';
import { NotifyJobs } from '../src/modules/notify/internal/notify-jobs.js';
import { screenedInNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, type TestTenant, tenantQuery } from './support.js';

/**
 * Increment 162 (BR-NOTIF-001…008, BR-CASE-020, BR-INTAKE-052; phase 2 §4.6): core events become
 * notifications by the `notify.subscriptions` rules; overdue timers escalate to the case supervisor;
 * a restricted case's notifications reach only users who may read it; the inbox keeps read and
 * unread per user; e-mail goes to the delivery outbox (never sent from the API), held in quiet
 * hours or kept for the daily digest. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const SYSTEM = '00000000-0000-7000-8000-000000000000';

interface Row {
  id: string;
  type: string;
  subject: string;
  recordLabel: string | null;
  link: string;
  read: boolean;
  recordId: string | null;
}

describe.skipIf(!url)('Notifications (increment 162)', () => {
  let t: T;
  let investigationId = '';
  let reportId = '';
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const sql = (text: string, params: unknown[] = []) => tenantQuery(t.pool, t.agencyId, text, params);
  const inbox = async (u: string, query = '') =>
    (
      await api()
        .get(`/api/v1/notifications${query}`)
        .set(await as(u))
        .expect(200)
    ).body as { items: Row[]; total: number; unread: number };
  const reminders = () =>
    t.app
      .get(UnitOfWork)
      .run({ agencyId: t.agencyId, userId: SYSTEM, correlationId: 'syn-reminders' }, (tx) =>
        t.app.get(NotifyJobs).timerReminders(tx),
      );
  const typesOf = async (u: string) => (await inbox(u)).items.map((i) => i.type).sort();

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        otherSupervisor: ['casesup'],
        caseworker: ['caseworker'],
        otherWorker: ['caseworker'],
      },
      { productDefaults: true },
    )) as T;
    investigationId = (await screenedInNeglectReport(api, as, t.users['caseworker']!.id)).investigationId;
    const [row] = await sql('SELECT report_id FROM investigation.investigation WHERE id = $1', [
      investigationId,
    ]);
    reportId = row!['report_id'] as string;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('turns submission, decision and assignment events into notifications for the right people', async () => {
    const sup = await inbox('supervisor');
    const request = sup.items.find((i) => i.type === 'approval-request');
    expect(request?.subject).toMatch(/^Waiting for your approval: /);
    expect(request?.link).toBe(`/app/intake/reports/${reportId}`);
    expect((await inbox('intakeWorker')).items.map((i) => i.type)).toEqual(['approval-decision']);
    const worker = await inbox('caseworker');
    const assigned = worker.items.find((i) => i.type === 'assignment');
    expect(assigned?.recordLabel).toMatch(/^CPS-\d{2}-\d{5}$/);
    expect(assigned?.subject).toBe(`Assigned to you: ${assigned?.recordLabel}`);
    expect(assigned?.link).toBe(`/app/investigation/cases/${investigationId}`);
    // Nobody else is told; the supervisor who acted is not told about their own decision.
    expect((await inbox('otherWorker')).total).toBe(0);
    expect(sup.items.some((i) => i.type === 'approval-decision')).toBe(false);
  });

  it('tells the assigning supervisor when the worker accepts (BR-CASE-020)', async () => {
    await api()
      .post(`/api/v1/investigation/cases/${investigationId}/transitions/accept`)
      .set(await as('caseworker'))
      .expect(201);
    expect(await typesOf('supervisor')).toEqual(['approval-request', 'case-accepted']);
    expect((await inbox('otherSupervisor')).total).toBe(0);
  });

  it('keeps read and unread per user; opening marks read and returns the link; dismiss hides it', async () => {
    const before = await inbox('caseworker');
    expect(before.unread).toBe(before.total);
    const [first] = before.items;
    const opened = await api()
      .post(`/api/v1/notifications/${first!.id}/open`)
      .set(await as('caseworker'))
      .expect(201);
    expect(opened.body.link).toBe(first!.link);
    expect((await inbox('caseworker', '?state=read')).items.map((i) => i.id)).toEqual([first!.id]);
    const count = await api()
      .get('/api/v1/notifications/unread-count')
      .set(await as('caseworker'))
      .expect(200);
    expect(count.body.unread).toBe(before.unread - 1);
    // Another user can neither open nor change it.
    await api()
      .post(`/api/v1/notifications/${first!.id}/open`)
      .set(await as('otherWorker'))
      .expect(404);
    const other = await api()
      .post('/api/v1/notifications/dismiss')
      .set(await as('otherWorker'))
      .send({ ids: [first!.id] })
      .expect(201);
    expect(other.body.changed).toBe(0);
    await api()
      .post('/api/v1/notifications/unread')
      .set(await as('caseworker'))
      .send({ ids: [first!.id] })
      .expect(201);
    expect((await inbox('caseworker', '?state=unread')).total).toBe(before.unread);
    await api()
      .post('/api/v1/notifications/dismiss')
      .set(await as('caseworker'))
      .send({ ids: [first!.id] })
      .expect(201);
    expect((await inbox('caseworker')).total).toBe(before.total - 1);
    const [kept] = await sql('SELECT dismissed_at FROM notify.notification WHERE id = $1', [first!.id]);
    expect(kept!['dismissed_at']).not.toBeNull();
  });

  it('reminds before a timer is due, then escalates the overdue timer to the supervisor, once', async () => {
    await sql(
      `UPDATE workflow.timer SET due_at = now() + interval '2 hours' WHERE record_id = $1 AND key = 'case-closure'`,
      [investigationId],
    );
    await sql(
      `UPDATE workflow.timer SET due_at = now() - interval '2 hours' WHERE record_id = $1 AND key = 'face-to-face'`,
      [investigationId],
    );
    const first = await reminders();
    expect(first['dueSoon']).toBeGreaterThanOrEqual(1);
    expect(first['escalated']).toBeGreaterThanOrEqual(2);
    expect(await typesOf('caseworker')).toEqual(expect.arrayContaining(['timer-due-soon', 'timer-overdue']));
    const escalation = (await inbox('supervisor')).items.find((i) => i.type === 'timer-escalation');
    expect(escalation?.subject).toMatch(/^Overdue in your area: Face-to-face/);
    expect((await inbox('otherSupervisor')).total).toBe(0);
    const totals = [(await inbox('caseworker')).total, (await inbox('supervisor')).total];
    await reminders();
    expect([(await inbox('caseworker')).total, (await inbox('supervisor')).total]).toEqual(totals);
    // The case notifications: one record's notifications.
    const ofCase = await inbox('caseworker', `?recordId=${investigationId}`);
    expect(ofCase.items.every((i) => i.recordId === investigationId)).toBe(true);
  });

  it('a role audience reaches only users who may read the record: not when it is restricted', async () => {
    // An agency adds escalation level 2, to every supervisor, an hour after the due time.
    await sql(
      `UPDATE config.configuration_version v
          SET payload = jsonb_set(v.payload, '{rules}', v.payload->'rules' || $1::jsonb)
         FROM config.configuration_object o
        WHERE v.object_id = o.id AND o.key = 'notify.escalation' AND v.status = 'effective'`,
      [
        JSON.stringify([
          {
            id: 'all-supervisors',
            when: [{ any: true }],
            then: {
              level: 2,
              afterHours: 1,
              audience: 'capability:investigation.case.approve',
              type: 'timer-escalation',
              template: 'timer-escalation',
              priority: 'urgent',
            },
          },
        ]),
      ],
    );
    await reminders();
    expect(await typesOf('otherSupervisor')).toEqual(['timer-escalation']);
    // The report becomes restricted; the timer is due again (a new due date reminds again).
    await sql('UPDATE intake.report SET restricted = true WHERE id = $1', [reportId]);
    await sql(
      `UPDATE workflow.timer SET due_at = now() - interval '3 hours' WHERE record_id = $1 AND key = 'face-to-face'`,
      [investigationId],
    );
    const supervisorBefore = (await inbox('supervisor')).total;
    await reminders();
    expect((await inbox('otherSupervisor')).total).toBe(1);
    expect((await inbox('supervisor')).total).toBe(supervisorBefore + 2);
  });

  it('queues e-mail without names in the subject, holds it in quiet hours, or keeps it for the digest', async () => {
    const mails = await sql(
      `SELECT d.subject, d.body, d.to_address, d.status, n.type FROM notify.delivery d
         JOIN notify.notification n ON n.id = d.notification_id WHERE d.recipient_user_id = $1`,
      [t.users['caseworker']!.id],
    );
    const overdue = mails.find((m) => m['type'] === 'timer-overdue');
    expect(overdue?.['subject']).toMatch(/^CCWIS: Overdue CPS-\d{2}-\d{5}$/);
    expect(overdue?.['body']).not.toMatch(/Face-to-face|SYN/);
    expect(overdue?.['status']).toBe('pending');
    expect(mails.some((m) => m['type'] === 'assignment')).toBe(false); // e-mail off by default

    // Preferences: If-Match, mandatory in-app stays on, quiet hours around now, assignments by digest.
    const prefs = await api()
      .get('/api/v1/notifications/preferences')
      .set(await as('supervisor'))
      .expect(200);
    expect(prefs.body.types.find((x: { type: string }) => x.type === 'timer-escalation').mandatory).toBe(
      true,
    );
    const hour = Number(
      new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/Chicago',
        hour: '2-digit',
        hourCycle: 'h23',
      }).format(new Date()),
    );
    const hh = (h: number) => `${String((h + 24) % 24).padStart(2, '0')}:00`;
    const body = {
      types: {
        'timer-escalation': { inApp: false, email: 'immediate' },
        'case-accepted': { inApp: true, email: 'daily' },
      },
      quietStart: hh(hour - 1),
      quietEnd: hh(hour + 2),
    };
    await api()
      .put('/api/v1/notifications/preferences')
      .set(await as('supervisor'))
      .set('If-Match', '7')
      .send(body)
      .expect(409);
    const saved = await api()
      .put('/api/v1/notifications/preferences')
      .set(await as('supervisor'))
      .set('If-Match', String(prefs.body.version))
      .send(body)
      .expect(200);
    expect(saved.body.types.find((x: { type: string }) => x.type === 'timer-escalation').inApp).toBe(true);
    await sql(
      `UPDATE workflow.timer SET due_at = now() - interval '4 hours' WHERE record_id = $1 AND key = 'face-to-face'`,
      [investigationId],
    );
    await reminders();
    const held = await sql(
      `SELECT next_attempt_at FROM notify.delivery WHERE recipient_user_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [t.users['supervisor']!.id],
    );
    expect(new Date(held[0]!['next_attempt_at'] as string).getTime()).toBeGreaterThan(Date.now());
  });

  it('collects digest e-mail into one daily message', async () => {
    const prefs = await api()
      .get('/api/v1/notifications/preferences')
      .set(await as('caseworker'))
      .expect(200);
    await api()
      .put('/api/v1/notifications/preferences')
      .set(await as('caseworker'))
      .set('If-Match', String(prefs.body.version))
      .send({ types: { 'timer-overdue': { inApp: true, email: 'daily' } }, quietStart: null, quietEnd: null })
      .expect(200);
    await sql(
      `UPDATE workflow.timer SET due_at = now() - interval '5 hours' WHERE record_id = $1 AND key = 'face-to-face'`,
      [investigationId],
    );
    await reminders();
    const waiting = await sql(
      `SELECT id FROM notify.notification WHERE recipient_user_id = $1 AND email_state = 'digest'`,
      [t.users['caseworker']!.id],
    );
    expect(waiting).toHaveLength(1);
    const result = await t.app
      .get(UnitOfWork)
      .run({ agencyId: t.agencyId, userId: SYSTEM, correlationId: 'syn-digest' }, (tx) =>
        t.app.get(NotifyJobs).digest(tx),
      );
    expect(result).toEqual({ users: 1, notifications: 1 });
    const digest = await sql(
      `SELECT subject FROM notify.delivery WHERE recipient_user_id = $1 AND notification_id IS NULL`,
      [t.users['caseworker']!.id],
    );
    expect(digest.map((d) => d['subject'])).toEqual(['CCWIS: 1 new notifications']);
  });
});
