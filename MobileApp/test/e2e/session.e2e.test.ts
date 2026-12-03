import { createHash } from 'node:crypto';
import * as brief from '../../src/core/db/repos/briefcase';
import * as meta from '../../src/core/db/repos/meta';
import * as outbox from '../../src/core/db/repos/outbox';
import { KEYS } from '../../src/core/security/keys';
import { textToRichNote } from '../../src/core/domain/contact-note-rules';
import { DEVICE_NOT_ALLOWED } from '../../src/runtime/session';
import * as visits from '../../src/services/contacts';
import { livePhone, settle, type LivePhone } from './live-phone';
import { startLiveServer, type LiveServer, type Summary } from './live-server';

/**
 * Sign-in, PIN, lock, offline window, tokens, sign-out, shared devices, wipe and revoke
 * (MOB-AUTH-01..06, MOB-SEC-03, MOB-SEC-07) end to end: the app's session over real HTTP to the
 * fake CCWIS server process, with the provider's sign-in page in between.
 */
jest.setTimeout(120_000);

const HOUR = 3_600_000;
let server: LiveServer;

beforeAll(async () => {
  server = await startLiveServer();
});
afterAll(async () => {
  await server.dispose();
});
afterEach(async () => {
  await server.admin('/switches', { offline: false, latencyMs: 0, clockOffsetMs: 0, serverErrors: false, loseResponses: 0 });
});

async function summary(): Promise<Summary> {
  return server.admin<Summary>('/summary');
}

/** A complete CPS home visit as a worker fills it in, submitted (queued, not yet sent). */
async function queueVisit(p: LivePhone): Promise<string> {
  const s = p.open();
  const c = (await brief.listCases(s.db)).find((x) => x.kind === 'cps')!;
  const people = c.data.people.map((x) => x.personId);
  const now = s.clock.now();
  const id = await visits.newVisit(s.ctx, 'cps', c.id);
  await visits.saveDraft(s.ctx, id, {
    type: 'home-visit',
    purposes: ['cps'],
    occurredAt: new Date(now - 60 * 60_000).toISOString(),
    endedAt: new Date(now - 30 * 60_000).toISOString(),
    location: '',
    locationCode: 'family-home',
    direction: 'initiated',
    completed: true,
    participantPersonIds: [people[0]!],
    subjectPersonIds: [people[1] ?? people[0]!],
    otherPersons: [],
    childSeenAlone: true,
    inResidence: null,
    travelMinutes: 15,
    notes: textToRichNote('Home visit. Child seen alone.'),
  });
  expect((await visits.submitVisit(s.ctx, id)).ok).toBe(true);
  return id;
}

describe('sign-in through the provider page (MOB-AUTH-01, API contract §11)', () => {
  it('publishes Keycloak-style discovery with PKCE S256 only', async () => {
    const d = (await (await fetch(`${server.origin}/realms/ccwis/.well-known/openid-configuration`)).json()) as Record<string, unknown>;
    expect(d).toMatchObject({
      issuer: `${server.origin}/realms/ccwis`,
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
    });
    expect(String(d['authorization_endpoint'])).toBe(`${server.origin}/realms/ccwis/protocol/openid-connect/auth`);
  });

  it('a wrong password keeps the worker on the provider page, and nothing is stored', async () => {
    const p = livePhone(server);
    await p.session.start();
    p.creds.password = 'not-the-password';
    await p.session.signIn();
    expect(p.oidc.trace.loginPageStatus).toBe(200);
    expect(p.oidc.trace.loginError).toBe('The user name or password is not correct.');
    expect(p.session.getState()).toMatchObject({ phase: 'signed-out', busy: false, message: null });
    expect(p.keyStore.data.size).toBe(0);
  });

  it('refuses a plain PKCE challenge, a reused code and a code sent with another verifier', async () => {
    const auth = `${server.origin}/realms/ccwis/protocol/openid-connect/auth`;
    const token = `${server.origin}/realms/ccwis/protocol/openid-connect/token`;
    const base = { client_id: 'ccwis-mobile', redirect_uri: 'ccwisfield://auth/callback', username: 'worker1', password: 'field-demo' };
    const plain = await fetch(auth, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ ...base, code_challenge: 'abc', code_challenge_method: 'plain' }).toString(),
      redirect: 'manual',
    });
    expect(plain.status).toBe(400);

    const verifier = 'x'.repeat(50);
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const ok = await fetch(auth, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ ...base, code_challenge: challenge, code_challenge_method: 'S256' }).toString(),
      redirect: 'manual',
    });
    expect(ok.status).toBe(302);
    const code = new URL(ok.headers.get('location')!).searchParams.get('code')!;
    const exchange = (v: string) =>
      fetch(token, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'authorization_code', client_id: 'ccwis-mobile', code, redirect_uri: base.redirect_uri, code_verifier: v }).toString(),
      });
    const wrong = await exchange('y'.repeat(50));
    expect(wrong.status).toBe(400);
    // The failed attempt used the code up: the right verifier can no longer use it either.
    const reused = await exchange(verifier);
    expect(reused.status).toBe(400);
    expect(await reused.json()).toMatchObject({ error: 'invalid_grant' });
  });

  it('first use: sign-in, PIN, device registration with its push token, briefcase and settings', async () => {
    const p = livePhone(server);
    await p.session.start();
    expect(p.session.getState().phase).toBe('signed-out');
    await p.session.signIn();
    expect(p.oidc.trace.redirect).toMatch(/^ccwisfield:\/\/auth\/callback\?code=/);
    expect(p.oidc.trace.tokenStatus).toBe(200);
    expect(p.session.getState()).toMatchObject({ phase: 'set-pin', account: { displayName: 'Jordan Ellis' } });
    expect(await p.session.setPin('123456', false)).toBe(false);
    expect(p.session.getState().message).toMatch(/not all the same or in a simple sequence/);
    expect(await p.session.setPin('284913', false)).toBe(true);
    const s = p.open();
    await s.engine.syncNow('manual');

    const sum = await summary();
    const mine = sum.devices.filter((d) => d.deviceId === s.ctx.deviceId);
    expect(mine).toEqual([{ deviceId: s.ctx.deviceId, platform: 'android', status: 'active', user: 'worker1' }]);
    const cases = await brief.listCases(s.db);
    const assigned = new Set(sum.cases.filter((c) => c.worker === 'worker1' && c.status === 'open').map((c) => c.caseNumber));
    expect(cases.length).toBeGreaterThan(0);
    // Only open cases assigned to this worker (restricted and sealed ones are left out by CCWIS).
    for (const c of cases) expect(assigned.has(c.data.caseNumber)).toBe(true);
    expect(await meta.getMeta(s.db, 'time_zone')).toBe('America/Chicago');
    expect(s.engine.getStatus()).toMatchObject({ reachability: 'online', blocked: null });
    // Tokens never sit in the key store in plain text, and the access token is never stored (MOB-SEC-07).
    const stored = [...p.keyStore.data.values()].join('\n');
    expect(p.oidc.trace.issued.length).toBeGreaterThan(0);
    for (const t of p.oidc.trace.issued) expect(stored).not.toContain(t);
    expect(p.keyStore.data.has(KEYS.refreshToken)).toBe(true);
    // Every request carried the device id and a correlation id the server echoed.
    const log = server.log.filter((l) => l.includes('/api/v1/mobile/'));
    expect(log.some((l) => / GET \/api\/v1\/mobile\/bootstrap 200$/.test(l))).toBe(true);
    expect(log.some((l) => / POST \/api\/v1\/mobile\/devices 200$/.test(l))).toBe(true);
    s.engine.stop();
  });
});

describe('unlock, lock and the offline window (MOB-AUTH-02..04)', () => {
  it('unlocks with the PIN while CCWIS is down; a new app process refreshes its token over HTTP', async () => {
    const p = livePhone(server);
    await p.firstUse();
    await p.session.lock();
    expect(p.session.getState().phase).toBe('locked');

    await server.stop();
    try {
      await p.session.unlockWithPin('111112');
      expect(p.session.getState()).toMatchObject({ phase: 'locked', attemptsLeft: 9 });
      expect(p.session.getState().message).toMatch(/9 attempts left/);
      await p.session.unlockWithPin('284913');
      expect(p.session.getState().phase).toBe('unlocked');
      // Unlocking never needed CCWIS; a sync now finds it unreachable and keeps the work.
      const id = await queueVisit(p);
      await p.open().engine.syncNow('manual');
      expect(p.open().engine.getStatus().reachability).toBe('offline');
      expect((await outbox.listForRecord(p.open().db, id))[0]!.state).toBe('queued');
    } finally {
      await server.start();
    }

    // The OS ended the app: the next process has only the sealed refresh token.
    p.open().engine.stop();
    const next = p.restart();
    await next.start();
    expect(next.getState().phase).toBe('locked');
    await next.unlockWithPin('284913');
    expect(next.getState().phase).toBe('unlocked');
    const before = p.oidc.trace.refreshes;
    await p.open().engine.syncNow('foreground');
    expect(p.oidc.trace.refreshes).toBe(before + 1);
    expect(p.open().engine.getStatus()).toMatchObject({ reachability: 'online', blocked: null });
    expect((await outbox.counts(p.open().db)).unsent).toBe(0);
    p.open().engine.stop();
  });

  it('after the offline window only an online sign-in opens the store; queued work survives and then sends', async () => {
    const p = livePhone(server);
    const s = await p.firstUse();
    await server.admin('/switches', { offline: true });
    const id = await queueVisit(p);
    await s.engine.syncNow('manual');
    await p.session.lock();

    p.advance(73 * HOUR);
    await p.session.unlockWithPin('284913');
    expect(p.session.getState().phase).toBe('expired');
    expect(p.session.backgroundSession()).toBeNull();
    // Sign-in needs CCWIS: offline it fails with the connection message.
    await p.session.signIn();
    expect(p.session.getState().message).toBe('Sign-in did not finish. Check the connection and try again.');

    await server.admin('/switches', { offline: false });
    await p.session.signIn();
    expect(p.session.getState()).toMatchObject({ phase: 'locked', message: 'Signed in. Unlock to continue.' });
    await p.session.unlockWithPin('284913');
    expect(p.session.getState().phase).toBe('unlocked');
    await p.open().engine.syncNow('sign-in');
    const items = await outbox.listForRecord(p.open().db, id);
    expect(items.map((i) => i.state)).toEqual(['applied']);
    p.open().engine.stop();
  });

  it('locks after inactivity and after time in the background (agency settings from bootstrap)', async () => {
    await server.admin('/settings', { inactivityLockSeconds: 120, backgroundLockSeconds: 30 });
    try {
      const p = livePhone(server);
      const s = await p.firstUse();
      await s.engine.syncNow('manual');
      expect(s.settings.inactivityLockSeconds).toBe(120);
      p.advance(100_000);
      await p.session.checkInactivity();
      expect(p.session.getState().phase).toBe('unlocked');
      p.advance(30_000);
      await p.session.checkInactivity();
      expect(p.session.getState().phase).toBe('locked');
      await p.session.unlockWithPin('284913');
      p.session.appStateChanged('background');
      p.advance(20_000);
      p.session.appStateChanged('active');
      expect(p.session.getState().phase).toBe('unlocked');
      p.session.appStateChanged('background');
      p.advance(31_000);
      p.session.appStateChanged('active');
      await settle();
      expect(p.session.getState().phase).toBe('locked');
      p.open().engine.stop();
    } finally {
      await server.admin('/settings', { inactivityLockSeconds: 300, backgroundLockSeconds: 60 });
    }
  });
});

describe('tokens (MOB-AUTH-04, MOB-SEC-07)', () => {
  it('an expired access token is refreshed once and the queue sends; a dead refresh token asks for sign-in and keeps the work', async () => {
    const p = livePhone(server);
    const s = await p.firstUse();
    await server.admin('/tokens/expire', {});
    const first = await queueVisit(p);
    const before = p.oidc.trace.refreshes;
    await s.engine.syncNow('submit');
    expect(p.oidc.trace.refreshes).toBe(before + 1);
    expect((await outbox.listForRecord(s.db, first))[0]!.state).toBe('applied');

    await server.admin('/tokens/expire', { refresh: true });
    const second = await queueVisit(p);
    await s.engine.syncNow('submit');
    expect(p.session.getState().needsSignIn).toBe(true);
    expect(s.engine.getStatus().blocked).toBe('auth-required');
    const held = (await outbox.listForRecord(s.db, second))[0]!;
    expect(held.state).toBe('queued');
    // A 401 is not the worker's fault: no attempt is counted against the item.
    expect(held.attempts).toBe(0);

    // The worker signs in again from the status bar; the store stays open and the queue sends.
    await p.session.signIn();
    expect(p.session.getState()).toMatchObject({ phase: 'unlocked', needsSignIn: false });
    await s.engine.syncNow('sign-in');
    expect((await outbox.listForRecord(s.db, second))[0]!.state).toBe('applied');
    expect(s.engine.getStatus().blocked).toBeNull();
    s.engine.stop();
  });
});

describe('sign-out, shared devices, wipe and revoke (MOB-AUTH-05, -06, MOB-SEC-03)', () => {
  it('refuses sign-out while work is unsent; after it sends, signs out, revokes the refresh token and erases', async () => {
    const p = livePhone(server);
    const s = await p.firstUse();
    await server.admin('/switches', { offline: true });
    await queueVisit(p);
    await s.engine.syncNow('manual');
    expect(await p.session.signOut()).toEqual({ ok: false, unsent: 1 });
    expect(p.session.getState().phase).toBe('unlocked');

    await server.admin('/switches', { offline: false });
    await s.engine.syncNow('manual');
    const r = await p.session.signOut();
    expect(r).toEqual({ ok: true });
    expect(p.session.getState()).toMatchObject({ phase: 'signed-out', erasedReason: 'sign-out', account: null });
    expect(p.oidc.trace.revoked).toHaveLength(1);
    // CCWIS no longer accepts the revoked refresh token.
    const res = await fetch(`${server.origin}/realms/ccwis/protocol/openid-connect/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', client_id: 'ccwis-mobile', refresh_token: p.oidc.trace.revoked[0]! }).toString(),
    });
    expect(res.status).toBe(400);
    for (const k of [KEYS.pinRecord, KEYS.refreshToken, KEYS.account, KEYS.offlineWindowEnd]) expect(p.keyStore.data.has(k)).toBe(false);
  });

  it('a shared device changes user only after the first worker’s work is sent, then erases their data', async () => {
    const p = livePhone(server);
    const s = await p.firstUse();
    await server.admin('/switches', { offline: true });
    await queueVisit(p);
    await s.engine.syncNow('manual');
    await p.session.lock();
    await server.admin('/switches', { offline: false });
    // Worker 2 tries to sign in on the locked device.
    p.creds.username = 'worker2';
    // The store stays open behind the lock and background sync keeps running; stop it so the work is still unsent.
    s.engine.stop();
    await p.session.signIn();
    expect(p.session.getState().message).toBe(
      'Jordan Ellis has 1 item not yet sent to CCWIS. They must sign in and sync before someone else can use this device.',
    );
    expect(p.session.getState().phase).toBe('locked');
    // Worker 2's tokens were given back to the provider.
    expect(p.oidc.trace.revoked).toHaveLength(1);

    // Worker 1 unlocks and syncs; then worker 2 can sign in, and worker 1's data is gone.
    p.creds.username = 'worker1';
    await p.session.unlockWithPin('284913');
    p.open().engine.stop();
    const fresh = p.restart();
    await fresh.start();
    await fresh.unlockWithPin('284913');
    await p.open().engine.syncNow('manual');
    expect((await outbox.counts(p.open().db)).unsent).toBe(0);
    await p.session.lock();
    p.open().engine.stop();
    p.creds.username = 'worker2';
    await p.session.signIn();
    expect(p.session.getState()).toMatchObject({ phase: 'set-pin', account: { displayName: 'Riley Moreno' }, erasedReason: null });
    await p.session.setPin('482913', false);
    const s2 = p.open();
    await s2.engine.syncNow('manual');
    const sum = await summary();
    const theirs = sum.cases.filter((c) => c.worker === 'worker2' && c.status === 'open').map((c) => c.caseNumber).sort();
    const onDevice = (await brief.listCases(s2.db)).map((c) => c.data.caseNumber).sort();
    expect(onDevice.every((n) => theirs.includes(n))).toBe(true);
    expect(onDevice.some((n) => sum.cases.find((c) => c.caseNumber === n)?.worker === 'worker1')).toBe(false);
    s2.engine.stop();
  });

  it('CCWIS’s wipe flag crypto-erases at the next contact', async () => {
    const p = livePhone(server);
    const s = await p.firstUse();
    await server.admin(`/devices/${s.ctx.deviceId}/status`, { status: 'wipe' });
    await s.engine.syncNow('sign-in');
    await settle();
    expect(p.session.getState()).toMatchObject({ phase: 'signed-out', erasedReason: 'wipe' });
    expect(p.keyStore.data.has(KEYS.pinRecord)).toBe(false);
    // Signing in again on the wiped device: CCWIS still holds the wipe flag for it, so the device is refused
    // before a new PIN and store are made (session.ts signIn: "This device is not allowed to use CCWIS").
    await p.session.signIn();
    expect(p.session.getState()).toMatchObject({ phase: 'signed-out', message: DEVICE_NOT_ALLOWED });
  });

  it('a device CCWIS flagged for wipe while its offline time ran out is erased at the next sign-in', async () => {
    const p = livePhone(server);
    const s = await p.firstUse();
    const deviceId = s.ctx.deviceId;
    await queueVisit(p);
    await p.session.lock();
    p.advance(73 * HOUR);
    const next = p.restart();
    await next.start();
    expect(next.getState().phase).toBe('expired');
    await server.admin(`/devices/${deviceId}/status`, { status: 'wipe' });
    // The sign-in tells CCWIS which device this is, so the wipe flag is seen before the store opens.
    await next.signIn();
    expect(next.getState()).toMatchObject({ phase: 'signed-out', erasedReason: 'wipe', message: DEVICE_NOT_ALLOWED });
    expect(p.keyStore.data.has(KEYS.pinRecord)).toBe(false);
    expect(p.keyStore.data.has(KEYS.account)).toBe(false);
  });

  it('a revoked device locks to the sign-in screen and stops sending; its queue is kept and sends once CCWIS lets it in again (Project Documentation §8.7)', async () => {
    const p = livePhone(server);
    const s = await p.firstUse();
    const id = await queueVisit(p);
    const sent = (await summary()).contacts;
    await server.admin(`/devices/${s.ctx.deviceId}/status`, { status: 'revoked' });
    await s.engine.syncNow('sign-in');
    await settle();
    // "On revoked it locks and stops syncing" (API contract §5): the sign-in screen, the store closed.
    expect(p.session.getState()).toMatchObject({ phase: 'expired', deviceRevoked: true });
    expect(p.session.session()).toBeNull();
    expect(p.session.backgroundSession()).toBeNull();
    expect((await summary()).contacts).toBe(sent);
    // Still so after the app restarts; the PIN does not open the store.
    const next = p.restart();
    await next.start();
    expect(next.getState()).toMatchObject({ phase: 'expired', deviceRevoked: true });
    await next.unlockWithPin('284913');
    expect(next.getState().phase).toBe('expired');
    // Signing in is refused while CCWIS has the device revoked, and the work stays.
    await next.signIn();
    expect(next.getState()).toMatchObject({ phase: 'expired', deviceRevoked: true, message: DEVICE_NOT_ALLOWED });
    expect(p.keyStore.data.has(KEYS.pinRecord)).toBe(true);
    // The service desk lets the device in again: sign in, unlock, and the kept note sends.
    await server.admin(`/devices/${s.ctx.deviceId}/status`, { status: 'active' });
    await next.signIn();
    expect(next.getState()).toMatchObject({ phase: 'locked', deviceRevoked: false });
    await next.unlockWithPin('284913');
    const s2 = p.open();
    expect((await outbox.listForRecord(s2.db, id))[0]!.state).toBe('queued');
    await s2.engine.syncNow('manual');
    expect((await outbox.listForRecord(s2.db, id))[0]!.state).toBe('applied');
    expect((await summary()).contacts).toBe(sent + 1);
    s2.engine.stop();
  });

  it('stops sending below the minimum app version and keeps the queue (Spec tech §12.1)', async () => {
    const p = livePhone(server, { appVersion: '1.0.0' });
    const s = await p.firstUse();
    await server.admin('/minimum-version', { version: '1.2.0' });
    try {
      const id = await queueVisit(p);
      await s.engine.syncNow('sign-in');
      expect(s.engine.getStatus().blocked).toBe('update-required');
      expect((await outbox.listForRecord(s.db, id))[0]!.state).toBe('queued');
      await server.admin('/minimum-version', { version: '1.0.0' });
      await s.engine.syncNow('sign-in');
      expect(s.engine.getStatus().blocked).toBeNull();
      expect((await outbox.listForRecord(s.db, id))[0]!.state).toBe('applied');
    } finally {
      await server.admin('/minimum-version', { version: '1.0.0' });
      s.engine.stop();
    }
  });
});
