import { uuidv7 } from '@ccwis/db';
import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { expect } from 'vitest';
import { ADMIN_GRANTS } from './config-override.js';
import { screenedInNeglectReport } from './removal-flow.js';
import { noteFields, startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * The CCWIS Field mobile app's tests (mobile*.int.spec.ts): a tenant whose caseworker and supervisor
 * hold `mobile.app.use`, a desk worker with the same casework grants but not the app, a user with
 * the app and no casework grants, a device administrator, and an open CPS case of a screened-in
 * neglect report assigned to the caseworker. Synthetic data only.
 */
export type MobileTenant = TestTenant & { users: Record<string, SyntheticUser> };

export interface CommandResultBody {
  commandId: string;
  result: string;
  record?: Record<string, unknown>;
  reason?: string;
  error?: { code: string; details: { field?: string }[] };
}

const MOBILE: [string, 'read' | 'use' | 'full'][] = [['mobile.app.use', 'use']];

/** `config` adds API settings for one test file (for example C19's ADDRESS_GEOCODING). */
export function mobileWorld(config: Record<string, string> = {}) {
  let t: MobileTenant | undefined;
  const tenant = (): MobileTenant => {
    if (!t) throw new Error('start() first');
    return t;
  };
  const s: Record<string, string> = {};
  const device = uuidv7();
  const as = async (u: string) => ({ Authorization: `Bearer ${await tenant().token(tenant().users[u]!)}` });
  const api = () => request(tenant().app.getHttpServer());
  const phone = async (u = 'caseworker', id = device) => ({ ...(await as(u)), 'x-device-id': id });
  const commands = async (cmds: object[], u = 'caseworker', id = device): Promise<CommandResultBody[]> =>
    (
      await api()
        .post('/api/v1/mobile/commands')
        .set(await phone(u, id))
        .send({ commands: cmds })
        .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(200))
    ).body.results;
  const envelope = (type: string, payload: unknown, extra: Record<string, unknown> = {}) => ({
    commandId: uuidv7(),
    type,
    deviceSeq: 1,
    caseRef: { kind: 'cps', id: s['investigation'] },
    recordId: uuidv7(),
    dependsOn: [],
    baseVersion: null,
    capturedAt: new Date(Date.now() - 120_000).toISOString(),
    deviceClockOffsetMs: 0,
    payload,
    ...extra,
  });
  const cpsNote = (narrative = 'SYN: visited the family at home.') => ({
    type: 'face-to-face',
    purposes: ['assessment'],
    participantPersonIds: [s['parent']],
    ...noteFields(new Date(Date.now()).toISOString(), [s['child']!]),
    narrative,
  });
  const briefcase = async (u = 'caseworker') =>
    (
      await api()
        .get('/api/v1/mobile/briefcase')
        .set(await phone(u))
        .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(200))
    ).body;
  const register = async () =>
    api()
      .post('/api/v1/mobile/devices')
      .set(await phone())
      .send({
        deviceId: device,
        platform: 'android',
        osVersion: '15',
        appVersion: '1.0.0',
        model: 'SYN Pixel',
        mdmId: null,
        pushToken: 'synthetic-push-token',
        posture: { passcodeSet: true, rooted: false, attestation: null },
      })
      .expect(200);

  const start = async (): Promise<MobileTenant> => {
    const s3 = process.env['S3_ENDPOINT'];
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: [...ROLE_GRANTS['casesup']!, ...MOBILE],
        caseworker: [...ROLE_GRANTS['caseworker']!, ...MOBILE],
        // The same caseworker role without the app: the permission is what rolls the app out.
        desk: ROLE_GRANTS['caseworker']!,
        // The app without the casework grants: a command does no more than the web would allow.
        appOnly: [['platform.session.read', 'read'], ...MOBILE],
        director: ROLE_GRANTS['director']!,
        deviceAdmin: [
          ['platform.session.read', 'read'],
          ['mobile.device.manage', 'use'],
        ],
        // Two configuration administrators change the agency's mobile rules (maker and checker).
        config: ADMIN_GRANTS,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        otherWorker: ['caseworker'],
        deskWorker: ['desk'],
        appOnly: ['appOnly'],
        director: ['director'],
        admin: ['deviceAdmin'],
        configOne: ['config'],
        configTwo: ['config'],
      },
      {
        productDefaults: true,
        config: {
          S3_ENDPOINT: s3 ?? 'http://127.0.0.1:9',
          S3_BUCKET: process.env['S3_BUCKET'] ?? 'ccwis-documents',
          S3_REGION: 'us-east-1',
          ...(process.env['S3_ACCESS_KEY'] ? { S3_ACCESS_KEY: process.env['S3_ACCESS_KEY'] } : {}),
          ...(process.env['S3_SECRET_KEY'] ? { S3_SECRET_KEY: process.env['S3_SECRET_KEY'] } : {}),
          DOCUMENT_SCANNER: 'dev-skip',
          MOBILE_EXCEPTION_KEY: 'synthetic-test-only-mobile-exception-key-01',
          // The tests run the overdue sweep themselves (WorkerSafety.overdue), not on a timer.
          MOBILE_SAFETY_SWEEP_SECONDS: '0',
          ...config,
        },
      },
    )) as MobileTenant;
    const opened = await screenedInNeglectReport(api, as, t.users['caseworker']!.id);
    s['child'] = opened.child;
    s['parent'] = opened.parent;
    s['investigation'] = opened.investigationId;
    await api()
      .post(`/api/v1/investigation/cases/${s['investigation']}/transitions/accept`)
      .set(await as('caseworker'))
      .expect(201);
    return t;
  };

  /**
   * The family's service case (a service connection the director approves), assigned to the
   * caseworker as family worker; kept in `s.case`.
   */
  const serviceCase = async (): Promise<string> => {
    await api()
      .post(`/api/v1/investigation/cases/${s['investigation']}/requests`)
      .set(await as('caseworker'))
      .send({ kind: 'service-connection', note: 'SYN: services needed' })
      .expect(201);
    const list = await api()
      .get('/api/v1/work/approvals')
      .set(await as('director'))
      .expect(200);
    const item = list.body.find((a: { kind: string }) => a.kind === 'investigation.case-request');
    await api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as('director'))
      .set('If-Match', String(item.version))
      .send({ decision: 'approve', note: 'Synthetic review note' })
      .expect(201);
    const cps = await api()
      .get(`/api/v1/investigation/cases/${s['investigation']}`)
      .set(await as('caseworker'))
      .expect(200);
    s['case'] = cps.body.connectedServiceCase.id as string;
    await api()
      .post(`/api/v1/casework/cases/${s['case']}/transitions/assign`)
      .set(await as('supervisor'))
      .send({ workerId: tenant().users['caseworker']!.id })
      .expect(201);
    return s['case'];
  };

  return {
    s,
    device,
    as,
    api,
    phone,
    commands,
    envelope,
    cpsNote,
    briefcase,
    register,
    start,
    serviceCase,
    close: async () => {
      await t?.close();
    },
  };
}
