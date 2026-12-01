import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { screenedInNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 146 (CJAMS SAFE-C sections VI–VII, CPS-IR video v1 @47m54s–51m22s): the safety plan
 * grid (one row per danger answered Yes), the signature grid, and the safety decision derived from
 * them — only a drawn signature counts as signed (Q-SP1–Q-SP3); the worker may choose "unsafe".
 * The plan goes through the SAFE-C approval. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const NO_DANGERS = Object.fromEntries(Array.from({ length: 18 }, (_, i) => [`d${i + 1}`, 'no']));
const BASE = { ...NO_DANGERS, initiatedOn: '2026-10-16T09:00', completedOn: '2026-10-16T10:00' };
const D6 = { ...BASE, d6: 'yes', d6Comment: 'SYN: substance use reported' };
const ROW = {
  source: 'd6',
  specific: 'SYN parent',
  action: 'SYN parent enters treatment',
  completeBy: '2026-10-31',
  responsible: 'SYN parent',
  reevaluateOn: '2026-10-31',
};
const SIGNER = { name: 'SYN Parent', title: 'Alleged maltreator', signedOn: '2026-10-08' };

describe.skipIf(!url)('SAFE-C safety plan and signatures', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const status = (r: { status: number; body: unknown }, expected: number) =>
    expect(r.status, JSON.stringify(r.body)).toBe(expected);

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
      },
      { intakeWorker: ['intake'], supervisor: ['casesup'], caseworker: ['caseworker'] },
      { productDefaults: true },
    )) as T;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('serves the form with its decision table, so the decision shows live', async () => {
    const r = await api()
      .get('/api/v1/work/forms/cps-ir.safe-c')
      .set(await as('caseworker'))
      .expect(200);
    const fields = r.body.definition.sections.flatMap((s: { fields: unknown[] }) => s.fields);
    const decision = fields.find((f: { type: string }) => f.type === 'decision');
    expect(decision.decision.resolved.key).toBe('assessment.safe-c-decision');
    expect(decision.decision.manual).toEqual(['unsafe']);
    expect(fields.map((f: { key: string }) => f.key)).toEqual(
      expect.arrayContaining(['responses', 'plan', 'signers', 'safetyDecision']),
    );
    expect(fields.map((f: { key: string }) => f.key)).not.toContain('planSigned');
  });

  it('validates the plan and signatures and derives the decision; the supervisor approves it', async () => {
    const { child, investigationId } = await screenedInNeglectReport(api, as, t.users['caseworker']!.id);
    const base = `/api/v1/investigation/cases/${investigationId}`;
    const view = async (u = 'caseworker') =>
      (
        await api()
          .get(base)
          .set(await as(u))
          .expect(200)
      ).body;
    const v0 = await view();
    await api()
      .post(`${base}/transitions/accept`)
      .set(await as('caseworker'))
      .set('If-Match', String(v0.version))
      .send({})
      .expect((r) => status(r, 201));
    const submit = async (answers: object, expected: number) =>
      (
        await api()
          .post(`${base}/assessments`)
          .set(await as('caseworker'))
          .send({ type: 'safe-c', childPersonId: child, answers })
          .expect((r) => status(r, expected))
      ).body;
    const approveAll = async () => {
      const list = await api()
        .get('/api/v1/work/approvals')
        .set(await as('supervisor'))
        .expect(200);
      for (const item of list.body.filter((a: { kind: string }) => a.kind === 'investigation.assessment'))
        await api()
          .post(`/api/v1/work/approvals/${item.id}/decide`)
          .set(await as('supervisor'))
          .set('If-Match', String(item.version))
          .send({ decision: 'approve', note: 'SYN review' })
          .expect((r) => status(r, 201));
    };
    const latest = async () => (await view()).assessments.find((a: { type: string }) => a.type === 'safe-c');

    // A danger answered Yes needs its plan row and a signer; the video's messages come back.
    const missing = await submit({ ...D6, plan: [], signers: [] }, 422);
    const details = missing.details as { field: string; message: string }[];
    expect(details.find((d) => d.field === 'plan.d6.responsible')?.message).toBe(
      'Please enter Responsible Parties',
    );
    expect(details.find((d) => d.field === 'plan.d6.action')?.message).toBe('Please fill out this field.');
    expect(details.map((d) => d.field)).toContain('signers');
    // A signer row needs a drawing unless refused, unavailable or uploaded; a row for a No danger is refused.
    await submit({ ...D6, plan: [ROW], signers: [SIGNER] }, 422);
    await submit(
      { ...D6, plan: [ROW, { ...ROW, source: 'd7' }], signers: [{ ...SIGNER, signature: PNG }] },
      422,
    );
    await submit({ ...D6, plan: [ROW], signers: [{ ...SIGNER, signature: 'data:text/html,x' }] }, 422);

    // Refused to sign: not signed by all parties, so unsafe (the conservative default).
    await submit({ ...D6, plan: [ROW], signers: [{ ...SIGNER, refused: true }] }, 201);
    expect((await latest()).result).toBe('unsafe');
    await approveAll();

    // Drawn by every signer: conditionally safe with a signed plan (video @47m54s).
    await submit({ ...D6, plan: [ROW], signers: [{ ...SIGNER, signature: PNG }] }, 201);
    const signed = (await view('supervisor')).assessments.find(
      (a: { status: string; type: string }) => a.type === 'safe-c' && a.status === 'submitted',
    );
    expect(signed.result).toBe('conditionally-safe-plan');
    // The supervisor's read-only view has the plan and the signature.
    expect(signed.answers.plan[0].responsible).toBe('SYN parent');
    expect(signed.answers.signers[0].signature).toBe(PNG);
    await approveAll();

    // All No is safe; the worker may still choose unsafe with a reason, and only unsafe.
    await submit({ ...BASE, safetyDecision: 'safe' }, 422);
    await submit({ ...BASE, safetyDecision: 'unsafe', cannotAddress: true }, 201);
    expect(
      (await view()).assessments
        .filter((a: { type: string }) => a.type === 'safe-c')
        .map((a: { result: string }) => a.result),
    ).toEqual(expect.arrayContaining(['unsafe', 'conditionally-safe-plan']));
  });
});
