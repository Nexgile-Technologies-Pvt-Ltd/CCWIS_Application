import { StandInServer } from './stand-in-ccwis/src/server';
import { assessmentsOf, envelopesOf, signersOf } from './stand-in-ccwis/src/features/forms';
import * as brief from '../src/core/db/repos/briefcase';
import { refreshBriefcase } from '../src/core/sync/pull';
import * as outbox from '../src/core/db/repos/outbox';
import * as approvals from '../src/features/forms/approvals/service';
import * as repo from '../src/features/forms/assessments/repo';
import * as forms from '../src/features/forms/assessments/service';
import { MESSAGES } from '../src/features/forms/assessments/rules';
import * as sigRepo from '../src/features/forms/signatures/repo';
import * as signatures from '../src/features/forms/signatures/service';
import { onFeaturesPulled } from '../src/features/registry';
import { createDevice, sw, type TestDevice } from './device';

/** A tiny valid PNG data URL, as the signature pad produces (synthetic). */
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function caseOf(server: StandInServer, kind: 'cps' | 'service', family: string) {
  const c = server.state.cases.find((x) => x.kind === kind && x.caseLabel === `${family} family`);
  if (!c) throw new Error(family);
  return c;
}

const personWith = (c: ReturnType<typeof caseOf>, role: string) => c.people.find((p) => p.roles.includes(role))!;

/** First sign-in, as runtime/session.ts does it: the full briefcase (with the form definitions), then a sync. */
async function signIn(server: StandInServer, username = 'worker1'): Promise<TestDevice> {
  const dev = await createDevice(server, { username });
  await refreshBriefcase(dev.db, dev.api, new Date().toISOString());
  await dev.engine.syncNow('sign-in');
  return dev;
}

describe('assessments against the stand-in CCWIS (MOB-FORM-01, MOB-FORM-02, MOB-APPR-01, MOB-APPR-02)', () => {
  let server: StandInServer;
  let worker: TestDevice;
  let supervisor: TestDevice;

  beforeEach(async () => {
    server = new StandInServer();
    worker = await signIn(server);
    supervisor = await signIn(server, 'supervisor1');
  });

  afterEach(() => {
    worker.engine.stop();
    supervisor.engine.stop();
  });

  it('downloads the catalogue, the forms and the in-progress assessments with the briefcase (MOB-FORM-01, MOB-BRF-04)', async () => {
    const calder = caseOf(server, 'cps', 'Calder');
    const startable = await forms.startableOn(worker.ctx, 'cps', calder.id);
    expect(startable.map((t) => [t.template, t.label, t.formOnDevice])).toEqual(
      expect.arrayContaining([
        ['safety', 'Safety Assessment: CPS Response', true],
        ['risk', 'Risk Assessment: CPS Response', true],
        ['shelter-care-authorization', 'Shelter Care Authorization and Date of Hearing', true],
      ]),
    );
    const list = await forms.listCaseAssessments(worker.ctx, 'cps', calder.id);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ label: 'Safety Assessment: CPS Response', status: 'draft', editable: true, deviceOnly: false });

    const okafor = caseOf(server, 'service', 'Okafor');
    const returned = (await forms.listCaseAssessments(worker.ctx, 'service', okafor.id))[0]!;
    expect(returned).toMatchObject({ status: 'returned', editable: true, decisionNote: 'Add the date of the hearing to the summary.' });
    expect((await brief.getRefData(worker.db, 'safety-decision'))!.values.map((v) => v.key)).toEqual(['safe', 'safe-with-plan', 'unsafe']);
  });

  it('starts, fills and submits an assessment offline; the supervisor approves it online; the worker sees it approved', async () => {
    const calder = caseOf(server, 'cps', 'Calder');
    const mia = personWith(calder, 'alleged-victim');
    await sw(server, '/switches', { offline: true });

    const id = await forms.startAssessment(worker.ctx, 'cps', calder.id, 'safety', { childPersonId: mia.personId });
    const opened = await forms.openAssessment(worker.ctx, 'cps', calder.id, id);
    expect(opened.perChild).toBe(true);
    expect(opened.children).toContain(mia.personId);
    expect(opened.editable).toBe(true);

    // A required answer missing: the device refuses with CCWIS's own form-engine message.
    await forms.saveAnswers(worker.ctx, id, { threatNone: true });
    const refused = await forms.submitAssessment(worker.ctx, id);
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.errors.map((e) => [e.field, e.code])).toContainEqual(['decision', 'REQUIRED']);

    await forms.saveAnswers(worker.ctx, id, { threatNone: true, decision: 'safe' });
    const sent = await forms.submitAssessment(worker.ctx, id);
    expect(sent).toEqual({ ok: true, commandIds: [expect.any(String)] });
    const queued = (await forms.listCaseAssessments(worker.ctx, 'cps', calder.id)).find((a) => a.id === id)!;
    expect(queued).toMatchObject({ status: 'sending', editable: false, deviceOnly: true });
    await expect(forms.saveAnswers(worker.ctx, id, { decision: 'unsafe' })).rejects.toThrow('ASSESSMENT_READ_ONLY');

    // Back online: CCWIS records it as submitted and queues it for the case supervisor.
    await sw(server, '/switches', { offline: false });
    await worker.engine.syncNow('network');
    const rec = (await repo.getAssessment(worker.db, id))!;
    expect(rec).toMatchObject({ state: 'synced', serverStatus: 'submitted', serverVersion: 0, result: 'safe' });
    const held = assessmentsOf(server.state)[id]!;
    expect(held).toMatchObject({ status: 'submitted', childPersonIds: [mia.personId], result: 'safe' });
    const row = server.state.approvals.find((a) => a.subjectId === id)!;
    expect(row).toMatchObject({ kind: 'investigation.assessment', title: `Safety assessment · ${calder.caseNumber}`, summary: 'Result: safe' });

    // MOB-APPR-01: the supervisor's inbox has it after a sync.
    await supervisor.engine.syncNow('manual');
    const inbox = await approvals.listInbox(supervisor.ctx);
    expect(inbox.map((i) => i.id)).toContain(row.id);
    expect(await approvals.canDecideApprovals(supervisor.ctx)).toBe(true);
    const decided = await approvals.decide(supervisor.ctx, supervisor.api, row.id, 'approve');
    expect(decided).toEqual({ ok: true, decision: 'approve' });
    expect((await approvals.listInbox(supervisor.ctx)).map((i) => i.id)).not.toContain(row.id);

    await worker.engine.syncNow('manual');
    const after = (await forms.listCaseAssessments(worker.ctx, 'cps', calder.id)).find((a) => a.id === id)!;
    expect(after).toMatchObject({ status: 'approved', editable: false });
  });

  it('a return needs a note; the worker sees the note, changes the answers and sends it again', async () => {
    const calder = caseOf(server, 'cps', 'Calder');
    const mia = personWith(calder, 'alleged-victim');
    const id = await forms.startAssessment(worker.ctx, 'cps', calder.id, 'safety', { childPersonId: mia.personId });
    await forms.saveAnswers(worker.ctx, id, { threatSupervision: true, decision: 'unsafe' });
    expect((await forms.submitAssessment(worker.ctx, id)).ok).toBe(true);
    await worker.engine.syncNow('submit');
    const row = server.state.approvals.find((a) => a.subjectId === id)!;
    // An unsafe decision is flagged for a 24-hour decision (work.approval-24h).
    expect(row.within).toMatchObject({ hours: 24, reason: 'Unsafe safety decision' });

    await supervisor.engine.syncNow('manual');
    const flagged = (await approvals.listInbox(supervisor.ctx)).find((i) => i.id === row.id);
    expect(flagged).toMatchObject({ urgent: true, decideBy: row.within!.by });
    const noNote = await approvals.decide(supervisor.ctx, supervisor.api, row.id, 'return', '   ');
    expect(noNote).toMatchObject({ ok: false, reason: 'invalid', message: 'Say what needs to change before returning it.' });
    expect(await approvals.decide(supervisor.ctx, supervisor.api, row.id, 'return', 'Describe what the children were left without.')).toEqual({
      ok: true,
      decision: 'return',
    });

    await worker.engine.syncNow('manual');
    const listed = (await forms.listCaseAssessments(worker.ctx, 'cps', calder.id)).find((a) => a.id === id)!;
    expect(listed).toMatchObject({ status: 'returned', editable: true, decisionNote: 'Describe what the children were left without.' });
    const opened = await forms.openAssessment(worker.ctx, 'cps', calder.id, id);
    expect(opened.record).toMatchObject({ serverStatus: 'returned', serverVersion: 1 });

    await forms.saveAnswers(worker.ctx, id, { threatSupervision: true, threatNotes: 'Left alone for the afternoon.', decision: 'unsafe' });
    const again = await forms.submitAssessment(worker.ctx, id);
    // A revise of the answers, then the submit that depends on it.
    expect(again.ok && again.commandIds).toHaveLength(2);
    if (!again.ok) throw new Error('Could not queue the assessment.');
    const queued = (await outbox.listForRecord(worker.db, id)).filter((item) => again.commandIds.includes(item.commandId));
    expect(await outbox.counts(worker.db)).toMatchObject({ queued: 2 });
    expect(await outbox.workItemCounts(worker.db)).toMatchObject({ queued: 1 });
    expect(await outbox.workItemsByCase(worker.db)).toContainEqual({ case_kind: 'cps', case_id: calder.id, n: 1 });
    await outbox.markSending(worker.db, queued.map((item) => item.seq), 'test-batch', new Date().toISOString());
    expect(await outbox.workItemCounts(worker.db)).toMatchObject({ sending: 1, unsent: 1 });

    await worker.engine.syncNow('submit');
    expect((await outbox.listWorkItems(worker.db)).filter((item) => again.commandIds.includes(item.commandId))).toMatchObject([
      { type: 'assessment.submit', state: 'applied' },
    ]);
    expect(assessmentsOf(server.state)[id]).toMatchObject({ status: 'submitted', version: 3, answers: expect.objectContaining({ threatNotes: 'Left alone for the afternoon.' }) });
    expect(server.state.approvals.filter((a) => a.subjectId === id && a.status === 'pending')).toHaveLength(1);
    expect((await repo.getAssessment(worker.db, id))!).toMatchObject({ state: 'synced', serverStatus: 'submitted', serverVersion: 3 });
  });

  it('saves CCWIS’s draft as a draft, meets a version conflict, and keeps the worker’s changes on CCWIS’s newer version', async () => {
    const calder = caseOf(server, 'cps', 'Calder');
    const [draft] = await forms.listCaseAssessments(worker.ctx, 'cps', calder.id);
    const id = draft!.id;
    const opened = await forms.openAssessment(worker.ctx, 'cps', calder.id, id);
    expect(opened.record.answers).toMatchObject({ threatSupervision: true });

    await forms.saveAnswers(worker.ctx, id, { ...opened.record.answers, decision: 'safe-with-plan' });
    expect((await forms.saveDraftToCcwis(worker.ctx, id)).ok).toBe(true);
    await worker.engine.syncNow('submit');
    expect(assessmentsOf(server.state)[id]).toMatchObject({ status: 'draft', version: 1, answers: expect.objectContaining({ decision: 'safe-with-plan' }) });
    expect((await repo.getAssessment(worker.db, id))!).toMatchObject({ state: 'synced', serverVersion: 1 });

    // Someone changes it in CCWIS before the device's next save.
    await sw(server, `/forms/assessments/${id}/edit`, { answers: { planSummary: 'Written in the office.' } });
    await forms.saveAnswers(worker.ctx, id, { threatSupervision: true, decision: 'safe-with-plan', planSummary: 'Agreed at the visit.' });
    expect((await forms.saveDraftToCcwis(worker.ctx, id)).ok).toBe(true);
    await worker.engine.syncNow('submit');
    const conflict = (await forms.listCaseAssessments(worker.ctx, 'cps', calder.id)).find((a) => a.id === id)!;
    expect(conflict.status).toBe('attention');
    const blocked = await forms.saveDraftToCcwis(worker.ctx, id);
    expect(blocked).toMatchObject({ ok: false, reason: 'conflict' });

    await forms.keepMyChanges(worker.ctx, id);
    expect((await forms.saveDraftToCcwis(worker.ctx, id)).ok).toBe(true);
    await worker.engine.syncNow('submit');
    expect(assessmentsOf(server.state)[id]).toMatchObject({ version: 3, answers: expect.objectContaining({ planSummary: 'Agreed at the visit.' }) });
    expect((await outbox.listForRecord(worker.db, id)).filter((i) => i.state === 'attention')).toHaveLength(0);
  });

  it('takes CCWIS’s copy instead of the device’s changes after a conflict', async () => {
    const calder = caseOf(server, 'cps', 'Calder');
    const id = (await forms.listCaseAssessments(worker.ctx, 'cps', calder.id))[0]!.id;
    await forms.openAssessment(worker.ctx, 'cps', calder.id, id);
    await sw(server, `/forms/assessments/${id}/edit`, { answers: { threatNotes: 'Changed in CCWIS.' } });
    await forms.saveAnswers(worker.ctx, id, { threatBasicNeeds: true });
    await forms.saveDraftToCcwis(worker.ctx, id);
    await worker.engine.syncNow('submit');
    await forms.takeCcwisCopy(worker.ctx, id);
    const rec = (await repo.getAssessment(worker.db, id))!;
    expect(rec).toMatchObject({ state: 'synced', serverVersion: 1 });
    expect(rec.answers).toMatchObject({ threatNotes: 'Changed in CCWIS.', threatSupervision: true });
    expect(rec.answers['threatBasicNeeds']).toBeUndefined();
  });

  it.each(['when keeping changes', 'when reopening an older draft'])('clears a submission blocked by a superseded save %s', async (when) => {
    const calder = caseOf(server, 'cps', 'Calder');
    const [draft] = await forms.listCaseAssessments(worker.ctx, 'cps', calder.id);
    const { record } = await forms.openAssessment(worker.ctx, 'cps', calder.id, draft!.id);
    const id = record.id;
    const answers = { ...record.answers, decision: 'safe-with-plan' };
    await sw(server, `/forms/assessments/${id}/edit`, { answers: { threatNotes: 'Changed in CCWIS.' } });
    await forms.saveAnswers(worker.ctx, id, answers);
    const submitted = await forms.submitAssessment(worker.ctx, id);
    if (!submitted.ok) throw new Error('Could not queue test assessment.');
    const [saveId, submitId] = submitted.commandIds;
    await worker.engine.syncNow('submit');
    expect(await outbox.listForRecord(worker.db, id)).toEqual(expect.arrayContaining([
      expect.objectContaining({ commandId: saveId, state: 'attention', reason: 'conflict' }),
      expect.objectContaining({ commandId: submitId, state: 'queued', dependsOn: [saveId] }),
    ]));
    expect(await outbox.workItemCounts(worker.db)).toMatchObject({ queued: 0, attention: 1, unsent: 1 });
    expect((await outbox.listWorkItems(worker.db)).find((item) => item.commandId === submitId)).toBeUndefined();

    if (when === 'when keeping changes') {
      await forms.keepMyChanges(worker.ctx, id);
      expect(await outbox.listForRecord(worker.db, id)).toContainEqual(expect.objectContaining({ commandId: submitId, state: 'superseded' }));
    } else {
      const now = new Date().toISOString();
      await outbox.markSuperseded(worker.db, saveId!, now);
      await repo.setState(worker.db, id, 'draft', now);
    }

    expect(await forms.openAssessment(worker.ctx, 'cps', calder.id, id)).toMatchObject({ status: 'draft', editable: true, record: { answers } });
    expect(await outbox.listForRecord(worker.db, id)).toContainEqual(expect.objectContaining({ commandId: submitId, state: 'superseded' }));
    expect(assessmentsOf(server.state)[id]).toMatchObject({ status: 'draft' });
  });

  it('a per-child assessment needs its child; CCWIS’s own refusals land in Needs attention with its message', async () => {
    const calder = caseOf(server, 'cps', 'Calder');
    const noChild = await forms.startAssessment(worker.ctx, 'cps', calder.id, 'safety');
    await forms.saveAnswers(worker.ctx, noChild, { threatNone: true, decision: 'safe' });
    const r = await forms.submitAssessment(worker.ctx, noChild);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors).toContainEqual({ field: 'childPersonId', code: 'REQUIRED', message: MESSAGES.chooseChild });

    // Routed to someone who does not approve CPS cases: only CCWIS knows (cps-assessment-review.ts queue).
    const mia = personWith(calder, 'alleged-victim');
    const id = await forms.startAssessment(worker.ctx, 'cps', calder.id, 'safety', { childPersonId: mia.personId });
    await forms.saveAnswers(worker.ctx, id, { threatNone: true, decision: 'safe' });
    expect((await forms.submitAssessment(worker.ctx, id, { supervisorId: server.user('worker2').id })).ok).toBe(true);
    await worker.engine.syncNow('submit');
    const rec = (await repo.getAssessment(worker.db, id))!;
    expect(rec.state).toBe('attention');
    expect(rec.errors).toEqual([{ field: 'supervisorId', code: 'INVALID', message: 'Choose a supervisor who approves CPS cases.' }]);
    expect(assessmentsOf(server.state)[id]).toBeUndefined();
    // Sent again without the wrong supervisor: the refused command is replaced.
    expect((await forms.submitAssessment(worker.ctx, id)).ok).toBe(true);
    await worker.engine.syncNow('submit');
    expect(assessmentsOf(server.state)[id]).toMatchObject({ status: 'submitted' });
  });

  it('one submission at a time per instrument and child (assessment-people.ts assertNoneWaiting)', async () => {
    const calder = caseOf(server, 'cps', 'Calder');
    const mia = personWith(calder, 'alleged-victim');
    const first = await forms.startAssessment(worker.ctx, 'cps', calder.id, 'safety', { childPersonId: mia.personId });
    await forms.saveAnswers(worker.ctx, first, { threatNone: true, decision: 'safe' });
    await forms.submitAssessment(worker.ctx, first);
    const second = await forms.startAssessment(worker.ctx, 'cps', calder.id, 'safety', { childPersonId: mia.personId });
    await forms.saveAnswers(worker.ctx, second, { threatNone: true, decision: 'safe' });
    await forms.submitAssessment(worker.ctx, second);
    await worker.engine.syncNow('submit');
    expect((await repo.getAssessment(worker.db, first))!.state).toBe('synced');
    expect((await repo.getAssessment(worker.db, second))!.errors?.[0]?.message).toBe(
      'This assessment is already waiting for your supervisor. Wait for the decision before submitting it again.',
    );
  });

  it('the inbox stays readable offline; decisions need a connection and follow CCWIS’s checks (MOB-APPR-02)', async () => {
    const inbox = await approvals.listInbox(supervisor.ctx);
    expect(inbox.length).toBeGreaterThanOrEqual(2);
    const item = inbox[0]!;
    expect(approvals.decisionState(item, false, true).approve).toEqual({ enabled: false, reason: approvals.APPROVAL_MESSAGES.offline });

    await sw(server, '/switches', { offline: true });
    expect(await approvals.decide(supervisor.ctx, supervisor.api, item.id, 'approve')).toMatchObject({ ok: false, reason: 'offline' });
    expect((await approvals.listInbox(supervisor.ctx)).map((i) => i.id)).toContain(item.id);
    await sw(server, '/switches', { offline: false });

    // Someone changed it since the device read it: 409, and the item stays.
    server.state.approvals.find((a) => a.id === item.id)!.version += 1;
    expect(await approvals.decide(supervisor.ctx, supervisor.api, item.id, 'approve')).toMatchObject({ ok: false, reason: 'conflict' });
    // Decided elsewhere: it leaves the device's inbox.
    const other = server.state.approvals.find((a) => a.id === item.id)!;
    other.status = 'approved';
    expect(await approvals.decide(supervisor.ctx, supervisor.api, item.id, 'approve')).toMatchObject({ ok: false, reason: 'gone' });
    expect((await approvals.listInbox(supervisor.ctx)).map((i) => i.id)).not.toContain(item.id);

    // The worker's own submission cannot be approved by them.
    const own = { ...inbox[1]!, ownSubmission: true };
    expect(approvals.decisionState(own, true, true).approve).toEqual({ enabled: false, reason: approvals.APPROVAL_MESSAGES.ownSubmission });
  });
});

describe('in-person e-signatures against the stand-in CCWIS (MOB-SIG-01, MOB-SIG-02)', () => {
  let server: StandInServer;
  let worker: TestDevice;

  beforeEach(async () => {
    server = new StandInServer();
    worker = await signIn(server);
  });

  afterEach(() => worker.engine.stop());

  function envelopeOf() {
    const okafor = caseOf(server, 'service', 'Okafor');
    const e = Object.values(envelopesOf(server.state)).find((x) => x.caseId === okafor.id)!;
    const signers = Object.values(signersOf(server.state))
      .filter((x) => x.envelopeId === e.id)
      .sort((a, b) => a.position - b.position);
    return { okafor, e, parent: signers[0]!, youth: signers[1]!, portal: signers[2]! };
  }

  const base = (okaforId: string, envelopeId: string) => ({ caseKind: 'service' as const, caseId: okaforId, envelopeId, identityCheck: 'photo-id', attested: true });

  it('shows the envelope with each signer in order', async () => {
    const { okafor, e, parent } = envelopeOf();
    const [view] = await signatures.listEnvelopes(worker.ctx, 'service', okafor.id);
    expect(view).toMatchObject({ id: e.id, title: 'Family service agreement', envelopeStatus: 'out-for-signature', methods: ['typed', 'drawn'], done: false });
    expect(view!.signers.map((x) => [x.name, x.status])).toEqual([
      [parent.name, 'next'],
      ['Ava Okafor', 'waiting'],
      ['Morgan Reyes', 'elsewhere'],
    ]);
  });

  it('captures signatures offline in signing order and CCWIS records them at sync; the last one completes the envelope', async () => {
    const { okafor, e, parent, youth, portal } = envelopeOf();
    await sw(server, '/switches', { offline: true });

    const early = await signatures.captureSignature(worker.ctx, { ...base(okafor.id, e.id), signerId: youth.id, method: 'typed', typedName: youth.name });
    expect(early).toEqual({ ok: false, message: `${parent.name} signs next.`, errors: [] });
    const wrongName = await signatures.captureSignature(worker.ctx, { ...base(okafor.id, e.id), signerId: parent.id, method: 'typed', typedName: 'Someone Else' });
    expect(wrongName).toMatchObject({ ok: false, message: `Type the signer's name as recorded: ${parent.name}.` });
    const notAttested = await signatures.captureSignature(worker.ctx, { ...base(okafor.id, e.id), attested: false, signerId: parent.id, method: 'typed', typedName: parent.name });
    expect(notAttested).toMatchObject({ ok: false, message: 'The signer must confirm the attestation.' });
    const unknownCheck = await signatures.captureSignature(worker.ctx, { ...base(okafor.id, e.id), identityCheck: 'fingerprint', signerId: parent.id, method: 'typed', typedName: parent.name });
    expect(unknownCheck).toMatchObject({ ok: false, errors: [{ field: 'identityCheck', code: 'UNKNOWN_CODE' }] });
    const noDrawing = await signatures.captureSignature(worker.ctx, { ...base(okafor.id, e.id), signerId: parent.id, method: 'drawn', drawnImage: 'data:image/jpeg;base64,AAAA', typedName: parent.name });
    expect(noDrawing).toMatchObject({ ok: false, message: 'Draw the signature.' });

    const one = await signatures.captureSignature(worker.ctx, { ...base(okafor.id, e.id), signerId: parent.id, method: 'typed', typedName: ` ${parent.name.toUpperCase()} ` });
    expect(one.ok).toBe(true);
    const two = await signatures.captureSignature(worker.ctx, { ...base(okafor.id, e.id), signerId: youth.id, method: 'drawn', drawnImage: PNG, typedName: youth.name, identityCheck: 'known-to-worker' });
    expect(two.ok).toBe(true);
    const twoItem = (await outbox.getItem(worker.db, (two as { commandId: string }).commandId))!;
    expect(twoItem.dependsOn).toEqual([(one as { commandId: string }).commandId]);
    let [view] = await signatures.listEnvelopes(worker.ctx, 'service', okafor.id);
    expect(view!.signers.map((x) => x.status)).toEqual(['sending', 'sending', 'elsewhere']);
    expect(view!.done).toBe(true);

    // The caregiver signs through the portal meanwhile; the youth's signature then completes the envelope.
    portal.status = 'signed';
    await sw(server, '/switches', { offline: false });
    await worker.engine.syncNow('network');
    expect(signersOf(server.state)[parent.id]).toMatchObject({ status: 'signed', method: 'typed', typedName: parent.name.toUpperCase(), identityCheck: 'photo-id', signedSha256: e.documentSha256 });
    expect(signersOf(server.state)[youth.id]).toMatchObject({ status: 'signed', method: 'drawn', drawnImage: PNG });
    expect(envelopesOf(server.state)[e.id]!.status).toBe('signed');
    expect(server.state.approvals.find((a) => a.subjectId === e.id)).toMatchObject({ kind: 'esign.execution', title: `Execute signed document · ${okafor.caseNumber}` });
    expect((await sigRepo.getCapture(worker.db, youth.id))!.state).toBe('synced');
    [view] = await signatures.listEnvelopes(worker.ctx, 'service', okafor.id);
    expect(view).toMatchObject({ envelopeStatus: 'signed' });
    expect(view!.signers.map((x) => x.status)).toEqual(['signed', 'signed', 'signed']);
  });

  it('CCWIS refuses a signature when the document changed since the envelope was made', async () => {
    const { okafor, e, parent } = envelopeOf();
    await sw(server, `/forms/documents/${e.documentId}/replace`, { text: 'A different file.' });
    const r = await signatures.captureSignature(worker.ctx, { ...base(okafor.id, e.id), signerId: parent.id, method: 'typed', typedName: parent.name });
    expect(r.ok).toBe(true);
    await worker.engine.syncNow('submit');
    const cap = (await sigRepo.getCapture(worker.db, parent.id))!;
    expect(cap.state).toBe('attention');
    expect(cap.errors?.[0]?.message).toBe('The document has changed since the envelope was made. Void it and start again.');
    expect(signersOf(server.state)[parent.id]!.status).toBe('pending');
    const [view] = await signatures.listEnvelopes(worker.ctx, 'service', okafor.id);
    expect(view!.signers[0]!.status).toBe('attention');
  });

  it('a refused signature is captured again; later captures are queued again behind it, in order', async () => {
    const { okafor, e, parent, youth } = envelopeOf();
    // The agency accepts drawn signatures only (esign.settings `methods`), changed after the case reached the device.
    await sw(server, '/forms/esign-methods', { methods: 'drawn' });
    const first = await signatures.captureSignature(worker.ctx, { ...base(okafor.id, e.id), signerId: parent.id, method: 'typed', typedName: parent.name });
    expect(first.ok).toBe(true);
    await worker.engine.syncNow('submit');
    expect((await sigRepo.getCapture(worker.db, parent.id))!.errors?.[0]?.message).toBe('The agency accepts drawn signatures.');
    // After the sync the device knows the agency's methods and refuses typed itself.
    const typedAgain = await signatures.captureSignature(worker.ctx, { ...base(okafor.id, e.id), signerId: parent.id, method: 'typed', typedName: parent.name });
    expect(typedAgain).toMatchObject({ ok: false, message: 'The agency accepts drawn signatures.' });
    const again = await signatures.captureSignature(worker.ctx, { ...base(okafor.id, e.id), signerId: parent.id, method: 'drawn', drawnImage: PNG, typedName: parent.name });
    expect(again.ok).toBe(true);
    const next = await signatures.captureSignature(worker.ctx, { ...base(okafor.id, e.id), signerId: youth.id, method: 'drawn', drawnImage: PNG, typedName: youth.name });
    expect(next.ok).toBe(true);
    await worker.engine.syncNow('submit');
    expect(signersOf(server.state)[parent.id]!.status).toBe('signed');
    expect(signersOf(server.state)[youth.id]!.status).toBe('signed');
    expect((await outbox.listForRecord(worker.db, parent.id)).map((i) => i.state).sort()).toEqual(['applied', 'superseded']);
  });
});

describe('forms on each sync and when a case leaves the device (MOB-BRF-04, MOB-BRF-05)', () => {
  let server: StandInServer;
  let worker: TestDevice;

  beforeEach(() => {
    server = new StandInServer();
  });

  afterEach(() => worker.engine.stop());

  it('the forms reach the device with an ordinary sync, without a full briefcase refresh', async () => {
    worker = await createDevice(server);
    await worker.engine.syncNow('manual');
    const calder = caseOf(server, 'cps', 'Calder');
    const startable = await forms.startableOn(worker.ctx, 'cps', calder.id);
    expect(startable.filter((t) => !t.formOnDevice)).toEqual([]);
    expect(startable.map((t) => t.template)).toEqual(expect.arrayContaining(['safety', 'risk']));
  });

  async function signInWithPullHook(): Promise<TestDevice> {
    const dev = await createDevice(server, { engine: { onPulled: onFeaturesPulled } });
    await refreshBriefcase(dev.db, dev.api, new Date().toISOString());
    await dev.engine.syncNow('sign-in');
    return dev;
  }

  it('a drawn image leaves once CCWIS shows the signer signed; settled forms work leaves with its case', async () => {
    worker = await signInWithPullHook();
    const okafor = caseOf(server, 'service', 'Okafor');
    const e = Object.values(envelopesOf(server.state)).find((x) => x.caseId === okafor.id)!;
    const parent = Object.values(signersOf(server.state)).find((x) => x.envelopeId === e.id && x.position === 1)!;

    // Opening the returned assessment keeps a copy on the device.
    const returned = (await forms.listCaseAssessments(worker.ctx, 'service', okafor.id))[0]!;
    await forms.openAssessment(worker.ctx, 'service', okafor.id, returned.id);
    expect(await repo.listAssessments(worker.db, 'service', okafor.id)).toHaveLength(1);

    const signed = await signatures.captureSignature(worker.ctx, {
      caseKind: 'service', caseId: okafor.id, envelopeId: e.id, signerId: parent.id,
      identityCheck: 'photo-id', attested: true, method: 'drawn', drawnImage: PNG, typedName: parent.name,
    });
    expect(signed.ok).toBe(true);
    await worker.engine.syncNow('manual');
    expect(signersOf(server.state)[parent.id]).toMatchObject({ status: 'signed', drawnImage: PNG });
    expect(await sigRepo.getCapture(worker.db, parent.id)).toMatchObject({ state: 'synced', drawnImage: null });

    // CCWIS closes the case: nothing is left to send, so the case and its forms work leave the device.
    okafor.status = 'closed';
    await worker.engine.syncNow('manual');
    expect(await brief.getCase(worker.db, 'service', okafor.id)).toBeNull();
    expect(await repo.listAssessments(worker.db, 'service', okafor.id)).toEqual([]);
    expect(await sigRepo.listForCase(worker.db, 'service', okafor.id)).toEqual([]);
  });

  it('unsent forms work keeps its case, and the drawn image, on the device', async () => {
    worker = await signInWithPullHook();
    const okafor = caseOf(server, 'service', 'Okafor');
    const e = Object.values(envelopesOf(server.state)).find((x) => x.caseId === okafor.id)!;
    const parent = Object.values(signersOf(server.state)).find((x) => x.envelopeId === e.id && x.position === 1)!;

    await sw(server, '/switches', { offline: true });
    const signed = await signatures.captureSignature(worker.ctx, {
      caseKind: 'service', caseId: okafor.id, envelopeId: e.id, signerId: parent.id,
      identityCheck: 'photo-id', attested: true, method: 'drawn', drawnImage: PNG, typedName: parent.name,
    });
    expect(signed.ok).toBe(true);
    okafor.status = 'closed';
    await sw(server, '/switches', { offline: false });
    await worker.engine.syncNow('network');

    // CCWIS refuses the signature for a closed case; the worker still holds it, so the case waits.
    const capture = (await sigRepo.getCapture(worker.db, parent.id))!;
    expect(capture.state).toBe('attention');
    expect(capture.drawnImage).toBe(PNG);
    expect((await brief.getCase(worker.db, 'service', okafor.id))?.removalPending).toBe('closed');
  });
});
