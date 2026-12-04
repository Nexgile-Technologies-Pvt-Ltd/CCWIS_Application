import { createHash, randomBytes } from 'node:crypto';
import { StandInServer } from './server';

const O = 'http://stand-in.ccwis.test';

describe('stand-in CCWIS', () => {
  it('signs in with authorization code + PKCE and rotates refresh tokens (API contract §11)', async () => {
    const s = new StandInServer();
    const disc = await (await s.fetch(`${O}/realms/ccwis/.well-known/openid-configuration`)).json();
    expect(disc.code_challenge_methods_supported).toEqual(['S256']);
    const verifier = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const page = await s.fetch(`${disc.authorization_endpoint}?client_id=ccwis-mobile&redirect_uri=ccwisfield://auth/callback&code_challenge=${challenge}&code_challenge_method=S256&state=xyz`);
    expect(await page.text()).toContain('Stand-in CCWIS sign-in');
    const form = new URLSearchParams({
      client_id: 'ccwis-mobile',
      redirect_uri: 'ccwisfield://auth/callback',
      code_challenge: challenge,
      code_challenge_method: 'S256',
      state: 'xyz',
      username: 'worker1',
      password: 'field-demo',
    });
    const post = await s.fetch(disc.authorization_endpoint, { method: 'POST', body: form.toString() });
    expect(post.status).toBe(302);
    const back = new URL(post.headers.get('location')!);
    expect(back.searchParams.get('state')).toBe('xyz');
    const tokenReq = (extra: Record<string, string>) =>
      s.fetch(disc.token_endpoint, { method: 'POST', body: new URLSearchParams({ client_id: 'ccwis-mobile', ...extra }).toString() });
    const wrong = await tokenReq({ grant_type: 'authorization_code', code: back.searchParams.get('code')!, code_verifier: 'nope', redirect_uri: 'ccwisfield://auth/callback' });
    expect(wrong.status).toBe(400);

    const post2 = await s.fetch(disc.authorization_endpoint, { method: 'POST', body: form.toString() });
    const code = new URL(post2.headers.get('location')!).searchParams.get('code')!;
    const t = await (await tokenReq({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: 'ccwisfield://auth/callback' })).json();
    expect(t.token_type).toBe('Bearer');
    const ping = await s.fetch(`${O}/api/v1/mobile/ping`, { headers: { authorization: `Bearer ${t.access_token}` } });
    expect(ping.status).toBe(200);
    expect((await ping.json()).serverTime).toMatch(/-0[56]:00$/);
    const r1 = await tokenReq({ grant_type: 'refresh_token', refresh_token: t.refresh_token });
    expect(r1.status).toBe(200);
    const again = await tokenReq({ grant_type: 'refresh_token', refresh_token: t.refresh_token });
    expect(again.status).toBe(400);
  });

  it('refuses calls without a token with the CCWIS error body', async () => {
    const s = new StandInServer();
    const res = await s.fetch(`${O}/api/v1/mobile/bootstrap`, { headers: { 'x-correlation-id': 'abcdefgh-1234' } });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ code: 'UNAUTHENTICATED', message: 'Sign in again.', details: [], correlationId: 'abcdefgh-1234' });
  });

  it('uploads a file to a presigned URL and checks its hash on completion (API contract §9)', async () => {
    const s = new StandInServer();
    const { access_token } = s.signIn('worker1', O);
    const h = { authorization: `Bearer ${access_token}`, 'content-type': 'application/json' };
    const bytes = new TextEncoder().encode('%PDF-1.7 synthetic');
    const sha = createHash('sha256').update(bytes).digest('hex');
    const c = s.state.cases[0]!;
    const docId = '019a3025-0000-7000-8000-000000000001';
    const attach = {
      commandId: '019a3025-0000-7000-8000-0000000000a1',
      type: 'file.attach',
      deviceSeq: 1,
      caseRef: { kind: c.kind, id: c.id },
      recordId: docId,
      dependsOn: [],
      baseVersion: null,
      capturedAt: new Date().toISOString(),
      deviceClockOffsetMs: 0,
      payload: { subjectType: c.kind === 'cps' ? 'investigation.case' : 'casework.service-case', subjectId: c.id, category: 'case-records', title: 'Signed plan', fileName: 'plan.pdf', contentType: 'application/pdf', sizeBytes: bytes.length, sha256: sha },
    };
    const r = await (await s.fetch(`${O}/api/v1/mobile/commands`, { method: 'POST', headers: h, body: JSON.stringify({ commands: [attach] }) })).json();
    expect(r.results[0].result).toBe('applied');
    const url = r.results[0].record.uploadUrl as string;
    const complete = { ...attach, commandId: '019a3025-0000-7000-8000-0000000000a2', type: 'file.complete', deviceSeq: 2, dependsOn: [attach.commandId], payload: { documentId: docId } };
    const early = await (await s.fetch(`${O}/api/v1/mobile/commands`, { method: 'POST', headers: h, body: JSON.stringify({ commands: [complete] }) })).json();
    expect(early.results[0]).toMatchObject({ result: 'rejected', error: { details: [{ code: 'NOT_UPLOADED' }] } });
    expect((await s.fetch(url, { method: 'PUT', headers: { 'content-type': 'image/png' }, body: bytes })).status).toBe(400);
    expect((await s.fetch(url, { method: 'PUT', headers: { 'content-type': 'application/pdf' }, body: bytes })).status).toBe(200);
    const done = await (await s.fetch(`${O}/api/v1/mobile/commands`, {
      method: 'POST',
      headers: h,
      body: JSON.stringify({ commands: [{ ...complete, commandId: '019a3025-0000-7000-8000-0000000000a3' }] }),
    })).json();
    expect(done.results[0].result).toBe('applied');
    // The same command id with other content is an idempotency mismatch.
    const mismatch = await (await s.fetch(`${O}/api/v1/mobile/commands`, {
      method: 'POST',
      headers: h,
      body: JSON.stringify({ commands: [{ ...attach, payload: { ...attach.payload, title: 'Other' } }] }),
    })).json();
    expect(mismatch.results[0].error.code).toBe('IDEMPOTENCY_MISMATCH');
  });

  it('decides an approval with If-Match (MOB-APPR-02)', async () => {
    const s = new StandInServer();
    const { access_token } = s.signIn('supervisor1', O);
    const a = s.state.approvals[0]!;
    const call = (ifMatch: string) =>
      s.fetch(`${O}/api/v1/work/approvals/${a.id}/decide`, {
        method: 'POST',
        headers: { authorization: `Bearer ${access_token}`, 'if-match': ifMatch, 'content-type': 'application/json' },
        body: JSON.stringify({ decision: 'approve' }),
      });
    expect((await call('"1"')).status).toBe(409);
    expect((await call(`"${a.version}"`)).status).toBe(200);
    expect(s.state.approvals.find((x) => x.id === a.id)?.status).toBe('approved');
    // Decided items leave the inbox; deciding again is refused as CCWIS does.
    expect((await call(`"${a.version}"`)).status).toBe(422);
  });

  it('applies the CCWIS approval rules: note to return, not own submission', async () => {
    const s = new StandInServer();
    const sup = s.user('supervisor1');
    const { access_token } = s.signIn('supervisor1', O);
    const a = s.state.approvals[1]!;
    const decide = (body: object) =>
      s.fetch(`${O}/api/v1/work/approvals/${a.id}/decide`, {
        method: 'POST',
        headers: { authorization: `Bearer ${access_token}`, 'if-match': String(a.version), 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    const r = await decide({ decision: 'return' });
    expect(r.status).toBe(422);
    expect((await r.json()).details).toEqual([{ field: 'note', code: 'REQUIRED', message: 'Say what needs to change before returning it.' }]);
    a.submittedById = sup.id;
    const own = await decide({ decision: 'approve' });
    expect(own.status).toBe(403);
    expect((await own.json()).message).toBe('You cannot approve something you submitted.');
    expect((await decide({ decision: 'return', note: 'Add the school contact.' })).status).toBe(200);
  });

  it('answers a switches read when a switch the device test script sets arrives, or after waitMs', async () => {
    const s = new StandInServer();
    const post = (body: object) => s.fetch(`${O}/__stand-in/switches`, { method: 'POST', body: JSON.stringify(body) });
    await post({ appearance: 'dark' });
    const started = Date.now();
    const waiting = s.fetch(`${O}/__stand-in/switches?appearanceApplied=dark&waitMs=5000`).then((r) => r.json());
    setTimeout(() => void post({ appearanceApplied: 'dark' }), 300);
    expect(await waiting).toMatchObject({ appearance: 'dark', appearanceApplied: 'dark' });
    expect(Date.now() - started).toBeLessThan(4000);
    const late = Date.now();
    expect(await (await s.fetch(`${O}/__stand-in/switches?appearanceApplied=light&waitMs=600`)).json()).toMatchObject({ appearanceApplied: 'dark' });
    expect(Date.now() - late).toBeGreaterThanOrEqual(500);
  });

  it('answers an audit read when the action asked for arrives, or after waitMs', async () => {
    const s = new StandInServer();
    const since = new Date(Date.now() - 1000).toISOString();
    const started = Date.now();
    const waiting = s.fetch(`${O}/__stand-in/audit?action=mobile.file.complete&since=${since}&waitMs=5000`).then((r) => r.json());
    setTimeout(() => {
      s.state.audit.push({ at: new Date().toISOString(), userId: null, deviceId: null, correlationId: null, action: 'mobile.file.complete', entityType: 'document', entityId: 'd1' });
    }, 300);
    const out = (await waiting) as { audit: { action: string }[] };
    expect(out.audit.map((a) => a.action)).toContain('mobile.file.complete');
    expect(Date.now() - started).toBeLessThan(4000);
    const late = Date.now();
    await s.fetch(`${O}/__stand-in/audit?action=mobile.contact.record&since=${since}&waitMs=600`);
    expect(Date.now() - late).toBeGreaterThanOrEqual(500);
  });
});
