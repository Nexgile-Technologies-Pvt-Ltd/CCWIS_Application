import type { CommandEnvelope } from '../../../../src/core/api/types';
import { uuidv7 } from '../../../../src/core/util/ids';
import { runCommand, type CommandContext } from '../commands';
import { seedState } from '../seed';
import '../server';
import type { StandInState } from '../state';
import { assessmentsOf, envelopesOf, signersOf } from './forms';

/**
 * The stand-in CCWIS's forms handlers follow CCWIS's own checks and messages (API contract §12), so the
 * device is tested against the refusals it will meet: cps-assessments.service.ts, case-assessments.ts,
 * assessment-lifecycle.ts, assessment-results.ts and esign.service.ts.
 */
let n = 0;
const rand = (k: number) => Uint8Array.from({ length: k }, () => (n = (n * 31 + 7) % 251));
const id = () => uuidv7(rand);

function setup() {
  const state = seedState(Date.parse('2026-12-03T15:00:00Z'));
  const worker = state.users.find((u) => u.username === 'worker1')!;
  const ctx: CommandContext = { state, user: worker, deviceId: null, correlationId: id(), now: Date.parse('2026-12-03T15:00:00Z'), origin: 'http://stand-in.ccwis.test' };
  return { state, ctx, calder: state.cases.find((c) => c.caseLabel === 'Calder family')!, okafor: state.cases.find((c) => c.caseLabel === 'Okafor family')! };
}

function cmd(ctx: CommandContext, c: { kind: 'cps' | 'service'; id: string }, type: string, recordId: string, payload: unknown, baseVersion: number | null = null) {
  const env: CommandEnvelope = {
    commandId: id(),
    type: type as CommandEnvelope['type'],
    deviceSeq: 1,
    caseRef: { kind: c.kind, id: c.id },
    recordId,
    dependsOn: [],
    baseVersion,
    payload,
    capturedAt: '2026-12-03T09:00:00-06:00',
    deviceClockOffsetMs: 0,
  } as CommandEnvelope;
  return runCommand(ctx, env);
}

const draftOf = (s: StandInState, caseId: string) => Object.values(assessmentsOf(s)).find((a) => a.caseId === caseId && a.status === 'draft')!;

describe('stand-in CCWIS assessments (MOB-FORM-01, MOB-FORM-02)', () => {
  it('refuses an unknown or legacy template with CCWIS’s messages', () => {
    const { ctx, calder } = setup();
    const unknown = cmd(ctx, calder, 'assessment.save', id(), { type: 'made-up', answers: {}, draft: true });
    expect(unknown).toMatchObject({ result: 'rejected', error: { code: 'VALIDATION_FAILED', details: [{ field: 'type', code: 'UNKNOWN_CODE' }] } });
    const legacy = cmd(ctx, calder, 'assessment.save', id(), { type: 'risk-assessment-legacy', answers: {}, draft: true });
    expect(legacy).toMatchObject({ result: 'rejected', error: { message: 'This is a read-only legacy assessment template; it cannot be started.' } });
    const badBody = cmd(ctx, calder, 'assessment.save', id(), { template: 'safety', answers: {} });
    expect(badBody).toMatchObject({ result: 'rejected', error: { message: 'Check the highlighted fields.' } });
  });

  it('creates a draft, revises it on its version, and refuses a stale version as a conflict', () => {
    const { state, ctx, calder } = setup();
    const child = calder.people.find((p) => p.roles.includes('alleged-victim'))!.personId;
    const aid = id();
    const created = cmd(ctx, calder, 'assessment.save', aid, { type: 'safety', childPersonId: child, answers: { decision: 'safe' }, draft: true });
    expect(created).toMatchObject({ result: 'applied', record: { id: aid, version: 0, status: 'draft', result: null } });
    const v0 = calder.version;
    expect(cmd(ctx, calder, 'assessment.save', aid, { answers: { decision: 'unsafe' } }, 0)).toMatchObject({ result: 'applied', record: { version: 1, status: 'draft' } });
    expect(calder.version).toBe(v0 + 1);
    const stale = cmd(ctx, calder, 'assessment.save', aid, { answers: { decision: 'safe' } }, 0);
    expect(stale).toMatchObject({ result: 'conflict', error: { code: 'VERSION_CONFLICT', details: [{ field: 'If-Match', code: 'STALE_VERSION', message: 'You sent version 0; it is now 1' }] } });
    expect(assessmentsOf(state)[aid]!.answers).toEqual({ decision: 'unsafe' });
  });

  it('a wrong answer is refused even in a draft; a submit needs every required answer', () => {
    const { ctx, calder } = setup();
    const wrong = cmd(ctx, calder, 'assessment.save', id(), { type: 'risk', answers: { riskLevel: 'extreme' }, draft: true });
    expect(wrong).toMatchObject({ result: 'rejected', error: { message: 'Check the highlighted answers.', details: [{ field: 'riskLevel', code: 'INVALID' }] } });
    const missing = cmd(ctx, calder, 'assessment.save', id(), { type: 'risk', answers: { riskLevel: 'low' } });
    expect(missing).toMatchObject({ result: 'rejected', error: { message: 'Check the highlighted answers.' } });
  });

  it('submits the seeded draft once; a second submit is refused; the case supervisor gets the approval', () => {
    const { state, ctx, calder } = setup();
    const draft = draftOf(state, calder.id);
    expect(cmd(ctx, calder, 'assessment.save', draft.id, { answers: { ...draft.answers, decision: 'safe' } }, 0).result).toBe('applied');
    const sent = cmd(ctx, calder, 'assessment.submit', draft.id, {});
    expect(sent).toMatchObject({ result: 'applied', record: { status: 'submitted', result: 'safe', version: 2 } });
    const approval = state.approvals.find((a) => a.subjectId === draft.id)!;
    expect(approval).toMatchObject({ kind: 'investigation.assessment', assigneeId: calder.supervisorId, status: 'pending', within: null });
    expect(cmd(ctx, calder, 'assessment.submit', draft.id, {})).toMatchObject({ result: 'rejected', error: { code: 'INVALID_TRANSITION', message: 'This assessment is already with the supervisor.' } });
    expect(cmd(ctx, calder, 'assessment.save', draft.id, { answers: {} }, 2)).toMatchObject({ error: { message: 'Only a draft or rejected assessment can be changed.' } });
  });

  it('the service case revises with the child it names and has no one-at-a-time rule', () => {
    const { state, ctx, okafor } = setup();
    const returned = Object.values(assessmentsOf(state)).find((a) => a.caseId === okafor.id)!;
    expect(returned.status).toBe('returned');
    const answers = { ...returned.answers, summary: 'Synthetic summary with the hearing date.' };
    expect(cmd(ctx, okafor, 'assessment.save', returned.id, { answers }, 2)).toMatchObject({ result: 'applied', record: { version: 3, status: 'returned' } });
    expect(cmd(ctx, okafor, 'assessment.submit', returned.id, {})).toMatchObject({ result: 'applied', record: { status: 'submitted' } });
    expect(state.approvals.find((a) => a.subjectId === returned.id)).toMatchObject({
      kind: 'casework.assessment',
      title: `Shelter Care Authorization and Date of Hearing · ${okafor.caseNumber}`,
    });
  });
});

describe('stand-in CCWIS e-signatures (MOB-SIG-01, MOB-SIG-02)', () => {
  function signing() {
    const s = setup();
    const e = Object.values(envelopesOf(s.state))[0]!;
    const signers = Object.values(signersOf(s.state)).sort((a, b) => a.position - b.position);
    return { ...s, e, signers };
  }
  const body = (name: string) => ({ method: 'typed', typedName: name, identityCheck: 'photo-id', attested: true });

  it('signs in order, in person only, and refuses another worker', () => {
    const { state, ctx, okafor, signers } = signing();
    const [parent, youth, portal] = signers as [(typeof signers)[0], (typeof signers)[0], (typeof signers)[0]];
    expect(cmd(ctx, okafor, 'esign.sign', youth.id, body(youth.name))).toMatchObject({ result: 'rejected', error: { message: `${parent.name} signs next.` } });
    expect(cmd(ctx, okafor, 'esign.sign', parent.id, body(parent.name))).toMatchObject({ result: 'applied', record: { envelopeStatus: 'out-for-signature' } });
    expect(cmd(ctx, okafor, 'esign.sign', youth.id, body(youth.name)).result).toBe('applied');
    expect(cmd(ctx, okafor, 'esign.sign', portal.id, body(portal.name))).toMatchObject({ error: { message: 'This signer signs through the portal or by email, not in person.' } });
    const other = { ...ctx, user: state.users.find((u) => u.username === 'worker2')! };
    expect(cmd(other, okafor, 'esign.sign', portal.id, body(portal.name))).toMatchObject({ result: 'forbidden' });
  });

  it('checks the document hash on every signature', () => {
    const { state, ctx, okafor, e, signers } = signing();
    state.documents[e.documentId]!.sha256 = '0'.repeat(64);
    expect(cmd(ctx, okafor, 'esign.sign', signers[0]!.id, body(signers[0]!.name))).toMatchObject({
      result: 'rejected',
      error: { code: 'INVALID_TRANSITION', message: 'The document has changed since the envelope was made. Void it and start again.' },
    });
  });
});
