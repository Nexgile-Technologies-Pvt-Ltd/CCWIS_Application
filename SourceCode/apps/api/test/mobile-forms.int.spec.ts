import { createHash } from 'node:crypto';
import { uuidv7 } from '@ccwis/db';
import { codeTables, type FormDefinition } from '@ccwis/engine-forms';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MFIRA } from './assessment-answers.js';
import { mobileWorld, type MobileTenant } from './mobile-flow.js';
import { tenantQuery } from './support.js';

/**
 * The CCWIS Field mobile app's API, part 3 (technical documentation §6.3, C16; MOB-FORM-01, MOB-FORM-02,
 * MOB-SIG-01, MOB-SIG-02): assessments on both case types and in-person e-signatures, run by the
 * existing assessment and e-signature services; and every command checked against the permission
 * its web endpoint needs. Real PostgreSQL with RLS; synthetic data only.
 */
const url = process.env['DATABASE_URL'];
const s3 = process.env['S3_ENDPOINT'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

interface Held {
  id: string;
  assessmentTemplates: { template: string; form: string; offered: boolean }[];
  assessments: Record<string, unknown>[];
  envelopes: Record<string, unknown>[];
}

describe.skipIf(!url)('Mobile API (CCWIS Field mobile app), part 3: assessments and e-signatures', () => {
  const w = mobileWorld();
  const { s, as, api, phone, commands, envelope, briefcase } = w;
  let t: MobileTenant;
  const cpsRef = () => ({ kind: 'cps', id: s['investigation'] });
  const svcRef = () => ({ kind: 'service', id: s['case'] });
  const held = (b: { cases: Held[] }, id: string | undefined): Held => {
    const c = b.cases.find((x) => x.id === id);
    if (!c) throw new Error(`case ${id} not in the briefcase`);
    return c;
  };
  /** The assessment's own audit entries (its module's `<module>.assessment-*` actions). */
  const auditOf = (assessmentId: string, module: 'investigation' | 'casework') =>
    tenantQuery<{ action: string; device_id: string | null; command_id: string | null }>(
      t.pool,
      t.agencyId,
      `select action, device_id, command_id from audit.audit_event
        where after->>'assessmentId' = $1 and action like $2 order by seq`,
      [assessmentId, `${module}.assessment-%`],
    );

  beforeAll(async () => {
    t = await w.start();
    await w.register();
  });

  afterAll(async () => {
    await w.close();
  });

  it('CPS: the catalogue, its forms and their code tables reach the device; a draft made offline keeps its id, changes at its version and goes to the supervisor', async () => {
    const b0 = await briefcase();
    const cps = held(b0, s['investigation']);
    const mfira = cps.assessmentTemplates.find((x) => x.template === 'mfira');
    expect(mfira, JSON.stringify(cps.assessmentTemplates)).toMatchObject({ offered: true });
    const form = (b0.forms as { key: string; version: number; definition: FormDefinition }[]).find(
      (f) => f.key === mfira!.form,
    );
    expect(form).toMatchObject({ version: expect.any(Number), definition: { key: mfira!.form } });
    const tables = (b0.referenceData as { key: string }[]).map((x) => x.key);
    expect(tables).toEqual(expect.arrayContaining(['assessment-type', ...codeTables(form!.definition)]));

    // A draft started offline: the device's id is the assessment's id.
    const id = uuidv7();
    const draft = { type: 'mfira', answers: { initiatedOn: MFIRA.initiatedOn }, draft: true };
    const create = envelope('assessment.save', draft, { caseRef: cpsRef(), recordId: id });
    const [created] = await commands([create]);
    expect(created, JSON.stringify(created)).toMatchObject({
      result: 'applied',
      record: { id, version: 0, status: 'draft', result: null },
    });
    // The same id as another command (its first answer was lost): refused, never a second assessment.
    const [again] = await commands([{ ...create, commandId: uuidv7() }]);
    expect(again).toMatchObject({ result: 'rejected', error: { code: 'VALIDATION_FAILED' } });

    // Changed at the version the device holds; a change from an older version is a conflict.
    const revise = envelope(
      'assessment.save',
      { answers: MFIRA },
      { caseRef: cpsRef(), recordId: id, baseVersion: 0 },
    );
    const [revised] = await commands([revise]);
    expect(revised, JSON.stringify(revised)).toMatchObject({
      result: 'applied',
      record: { id, version: 1, status: 'draft' },
    });
    const [stale] = await commands([
      envelope('assessment.save', { answers: MFIRA }, { caseRef: cpsRef(), recordId: id, baseVersion: 0 }),
    ]);
    expect(stale).toMatchObject({ result: 'conflict', error: { code: 'VERSION_CONFLICT' } });

    // Sent: the supervisor's queue has it, and the case page shows it with the device's id.
    const send = envelope(
      'assessment.submit',
      {},
      { caseRef: cpsRef(), recordId: id, dependsOn: [revise.commandId] },
    );
    const [sent] = await commands([send]);
    expect(sent, JSON.stringify(sent)).toMatchObject({
      result: 'applied',
      record: { id, version: 2, status: 'submitted', result: expect.any(String) },
    });
    const queue = await api()
      .get('/api/v1/work/approvals')
      .set(await as('supervisor'))
      .expect(200);
    expect(
      queue.body.some(
        (a: { kind: string; link: string }) =>
          a.kind === 'investigation.assessment' && a.link.endsWith(`?assessment=${id}`),
      ),
    ).toBe(true);
    const page = await api()
      .get(`/api/v1/investigation/cases/${s['investigation']}`)
      .set(await as('caseworker'))
      .expect(200);
    expect(page.body.assessments.find((a: { id: string }) => a.id === id)).toMatchObject({
      type: 'mfira',
      status: 'submitted',
    });

    // Back on the device at its new version, with its answers and the form version they were given on.
    const after = held(await briefcase(), s['investigation']);
    expect(after.assessments.find((a) => a.id === id)).toMatchObject({
      template: 'mfira',
      label: expect.any(String),
      status: 'submitted',
      version: 2,
      formKey: mfira!.form,
      formVersion: form!.version,
      answers: expect.objectContaining({ po1: 'no', initiatedOn: MFIRA.initiatedOn }),
    });
    // Every audit entry of the three commands carries the device and its command.
    const audit = await auditOf(id, 'investigation');
    expect(audit.map((a) => [a.action, a.device_id, a.command_id])).toEqual([
      ['investigation.assessment-drafted', w.device, create.commandId],
      ['investigation.assessment-revised', w.device, revise.commandId],
      ['investigation.assessment-submitted', w.device, send.commandId],
    ]);
    s['cpsAssessment'] = id;

    // The web's create body cannot choose the id: only the device's command sets it.
    const chosen = uuidv7();
    const web = await api()
      .post(`/api/v1/investigation/cases/${s['investigation']}/assessments`)
      .set(await as('caseworker'))
      .send({ ...draft, id: chosen })
      .expect(201);
    expect(web.body.id).not.toBe(chosen);
  });

  it('service case: an assessment goes through casework; one already sent is not changed; each case finds only its own', async () => {
    await w.serviceCase();
    const svc = held(await briefcase(), s['case']);
    expect(svc.assessmentTemplates.map((x) => x.template)).toContain('mfira');
    const id = uuidv7();
    const create = envelope(
      'assessment.save',
      { template: 'mfira', answers: MFIRA },
      { caseRef: svcRef(), recordId: id },
    );
    const [r] = await commands([create]);
    expect(r, JSON.stringify(r)).toMatchObject({
      result: 'applied',
      record: { id, version: 0, status: 'submitted', result: expect.any(String) },
    });
    const [late] = await commands([
      envelope('assessment.save', { answers: MFIRA }, { caseRef: svcRef(), recordId: id, baseVersion: 0 }),
    ]);
    expect(late).toMatchObject({ result: 'rejected', error: { code: 'INVALID_TRANSITION' } });
    const [onCps] = await commands([envelope('assessment.submit', {}, { caseRef: cpsRef(), recordId: id })]);
    expect(onCps).toMatchObject({ result: 'not-found' });
    const [cpsOnService] = await commands([
      envelope('assessment.submit', {}, { caseRef: svcRef(), recordId: s['cpsAssessment'] }),
    ]);
    expect(cpsOnService).toMatchObject({ result: 'not-found' });
    const after = held(await briefcase(), s['case']);
    expect(after.assessments.find((a) => a.id === id)).toMatchObject({
      template: 'mfira',
      status: 'submitted',
      version: 0,
      formVersion: expect.any(Number),
      answers: expect.objectContaining({ po1: 'no' }),
    });
    expect((await auditOf(id, 'casework')).map((a) => [a.action, a.device_id, a.command_id])).toEqual([
      ['casework.assessment-submitted', w.device, create.commandId],
    ]);
    // As on the CPS case, the web's create body cannot choose the id.
    const chosen = uuidv7();
    const web = await api()
      .post(`/api/v1/casework/cases/${s['case']}/assessments`)
      .set(await as('caseworker'))
      .send({ template: 'mfira', answers: { initiatedOn: MFIRA.initiatedOn }, draft: true, id: chosen })
      .expect(201);
    expect(web.body.id).not.toBe(chosen);
  });

  it.skipIf(!s3)(
    'e-signature: an envelope out for signature reaches the family worker; signatures are captured in order and the supervisor executes it',
    async () => {
      const file = Buffer.from('%PDF-1.4\nSYN family service agreement\n%%EOF\n');
      const ticket = (
        await api()
          .post('/api/v1/documents/upload-requests')
          .set(await as('caseworker'))
          .send({
            categoryKey: 'signed-agreements',
            subjectType: 'casework.service-case',
            subjectId: s['case'],
            title: 'SYN family service agreement',
            contentType: 'application/pdf',
            sizeBytes: file.length,
          })
          .expect(201)
      ).body;
      await fetch(ticket.uploadUrl, {
        method: 'PUT',
        headers: { 'content-type': 'application/pdf' },
        body: file,
      });
      await api()
        .post(`/api/v1/documents/${ticket.document.id}/complete`)
        .set(await as('caseworker'))
        .expect(201);
      const env = (
        await api()
          .post(`/api/v1/esign/cases/${s['case']}/envelopes`)
          .set(await as('caseworker'))
          .send({
            documentId: ticket.document.id,
            childPersonId: s['child'],
            title: 'SYN family service agreement',
            signers: [
              { role: 'parent', name: 'SYN Morgan Fieldstone', delivery: 'in-person' },
              { role: 'worker', name: 'SYN Case Worker', delivery: 'in-person' },
            ],
          })
          .expect(201)
      ).body.id as string;
      // Not sent yet: nothing to sign on the device.
      expect(held(await briefcase(), s['case']).envelopes).toEqual([]);
      await api()
        .post(`/api/v1/esign/envelopes/${env}/transitions/send`)
        .set(await as('caseworker'))
        .expect(201);
      const rows = held(await briefcase(), s['case']).envelopes;
      const sha256 = createHash('sha256').update(file).digest('hex');
      expect(rows).toEqual([
        expect.objectContaining({
          id: env,
          position: 1,
          signerName: 'SYN Morgan Fieldstone',
          status: 'pending',
          envelopeStatus: 'out-for-signature',
          delivery: 'in-person',
          documentId: ticket.document.id,
          sha256,
          methods: ['typed', 'drawn'],
        }),
        expect.objectContaining({ id: env, position: 2, signerName: 'SYN Case Worker', status: 'pending' }),
      ]);
      const [first, second] = rows as { signerId: string }[];
      const sign = (signerId: string, body: object, extra: object = {}) =>
        envelope(
          'esign.sign',
          { identityCheck: 'photo-id', attested: true, ...body },
          { caseRef: svcRef(), recordId: signerId, ...extra },
        );

      // In signing order only, through the e-signature service's own checks.
      const [early] = await commands([
        sign(second!.signerId, { method: 'typed', typedName: 'SYN Case Worker' }),
      ]);
      expect(early).toMatchObject({ result: 'rejected', error: { code: 'INVALID_TRANSITION' } });
      const one = sign(first!.signerId, { method: 'typed', typedName: 'SYN Morgan Fieldstone' });
      const [a] = await commands([one]);
      expect(a, JSON.stringify(a)).toMatchObject({
        result: 'applied',
        record: { id: first!.signerId, envelopeId: env, envelopeStatus: 'out-for-signature' },
      });
      const [dup] = await commands([one]);
      expect(dup).toMatchObject({ result: 'duplicate', record: { id: first!.signerId } });
      const [wrongCase] = await commands([
        sign(second!.signerId, { method: 'typed', typedName: 'SYN Case Worker' }, { caseRef: cpsRef() }),
      ]);
      expect(wrongCase).toMatchObject({ result: 'not-found' });
      const [b] = await commands([
        sign(second!.signerId, { method: 'drawn', typedName: 'SYN Case Worker', drawnImage: PNG }),
      ]);
      expect(b, JSON.stringify(b)).toMatchObject({
        result: 'applied',
        record: { id: second!.signerId, envelopeId: env, envelopeStatus: 'signed' },
      });

      // All signed: waiting for the case supervisor, who executes it from the approvals queue.
      const queue = await api()
        .get('/api/v1/work/approvals')
        .set(await as('supervisor'))
        .expect(200);
      expect(queue.body.some((x: { kind: string }) => x.kind === 'esign.execution')).toBe(true);
      expect(
        held(await briefcase(), s['case']).envelopes.map((x) => [x['status'], x['envelopeStatus']]),
      ).toEqual([
        ['signed', 'signed'],
        ['signed', 'signed'],
      ]);
      const audit = await tenantQuery<{ device_id: string | null }>(
        t.pool,
        t.agencyId,
        `select device_id from audit.audit_event where action = 'esign.signed' order by seq`,
      );
      expect(audit.map((x) => x.device_id)).toEqual([w.device, w.device]);
    },
  );

  it('a command needs the permission its web endpoint needs: refused, not queued as lost access', async () => {
    const [note] = await commands([envelope('contact.record', w.cpsNote())], 'appOnly');
    expect(note, JSON.stringify(note)).toMatchObject({ result: 'forbidden', error: { code: 'FORBIDDEN' } });
    expect(note!.reason).toBeUndefined();
    const [assessment] = await commands(
      [envelope('assessment.save', { type: 'mfira', answers: MFIRA }, { caseRef: cpsRef() })],
      'appOnly',
    );
    expect(assessment).toMatchObject({ result: 'forbidden' });
    const [file] = await commands(
      [
        envelope('file.attach', {
          subjectType: 'investigation.case',
          subjectId: s['investigation'],
          category: 'case-records',
          title: 'SYN form',
          fileName: 'syn.pdf',
          contentType: 'application/pdf',
          sizeBytes: 10,
          sha256: 'a'.repeat(64),
        }),
      ],
      'appOnly',
    );
    expect(file).toMatchObject({ result: 'forbidden' });
    await api()
      .post(`/api/v1/mobile/files/${uuidv7()}/upload-url`)
      .set(await phone('appOnly'))
      .expect(403);
    const queued = await tenantQuery<{ n: number }>(
      t.pool,
      t.agencyId,
      'select count(*)::int as n from mobile.sync_exception where user_id = $1',
      [t.users['appOnly']!.id],
    );
    expect(queued[0]!.n).toBe(0);
  });
});
