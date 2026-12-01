// Reporting and e-signature scenarios of tools/seed-scenarios-dev.mjs (local dev stack only):
// an AFCARS and a NYTD file run, a QA review cycle with a sampled and assigned review, and an
// e-signature envelope on SVC-26-00001 taken as far as its workflow allows. Everything goes through
// the API as the user whose role holds the permission; no SQL writes. Synthetic data only.
//
// Idempotent through the records themselves: a run for the period, a cycle or an envelope with the
// scenario's name is reused (and carried on from its current state), not made again.
import { SUFFIX, approve, get, post } from './dev-stack.mjs';

const QA = 'syn.qa'; // role qa: reporting.afcars.use, reporting.nytd.use, reporting.qa-review.manage
const WORKER = 'syn.caseworker'; // the family worker of SVC-26-00001 (esign.envelope.use)
const PERIOD = '2026-04-01'; // the April–September 2026 report period (1355.43(a))
const CASE_ID = '01a1bff9-ba19-7949-8919-bd7d3ae06e5d'; // SVC-26-00001
const LIVE = ['generated', 'returned', 'submitted', 'approved'];

/** A generated run for the period, or a new one (generating again would supersede the earlier). */
async function fileRun(kind) {
  const runs = await get(QA, `/reporting/${kind}/runs`);
  const existing = runs.find((r) => r.periodStart === PERIOD && LIVE.includes(r.status));
  const run = existing ?? (await post(QA, `/reporting/${kind}/runs`, { periodStart: PERIOD }));
  return { id: run.id, periodStart: run.periodStart, status: run.status, reused: Boolean(existing) };
}

const afcars = () => fileRun('afcars');
const nytd = () => fileRun('nytd');

/** A QA cycle over any open or closed case, sampled, with its first review assigned to syn.qa. */
async function qaCycle() {
  const name = `SYN SCN QA review cycle${SUFFIX}`;
  let cycle = (await get(QA, '/reporting/qa/cycles')).find((c) => c.name === name);
  cycle ??= await post(QA, '/reporting/qa/cycles', {
    name,
    sampleSize: 2,
    periodFrom: PERIOD,
    periodTo: '2026-12-31',
    criteria: { caseTypes: [], status: 'any' },
  });
  let detail = await get(QA, `/reporting/qa/cycles/${cycle.id}`);
  if (!detail.sampledAt) {
    await post(QA, `/reporting/qa/cycles/${cycle.id}/sample`);
    detail = await get(QA, `/reporting/qa/cycles/${cycle.id}`);
  }
  if (!detail.reviews.length) throw new Error(`Cycle ${cycle.id} sampled no case (pool ${detail.poolSize})`);
  const reviewer = (await get(QA, '/platform/session')).userId;
  const first = detail.reviews[0];
  if (!first.reviewerId) {
    const eligible = await get(QA, '/reporting/qa/reviewers');
    if (!eligible.some((r) => (r.id ?? r.userId) === reviewer))
      throw new Error('syn.qa is not among the reviewers the lead can assign');
    await post(
      QA,
      `/reporting/qa/reviews/${first.id}/assign`,
      { reviewerId: reviewer },
      { ifMatch: first.version },
    );
  }
  const mine = await get(QA, '/reporting/qa/reviews/mine');
  detail = await get(QA, `/reporting/qa/cycles/${cycle.id}`);
  return {
    cycleId: cycle.id,
    status: detail.status,
    poolSize: detail.poolSize,
    reviews: detail.reviews.map((r) => ({
      id: r.id,
      caseNumber: r.caseNumber,
      status: r.status,
      reviewer: r.reviewerName,
    })),
    mineForSynQa: mine.length,
  };
}

/** A one-page PDF (the scenario's document to sign). */
function pdf() {
  const text = 'SYN SCN e-signature scenario document. Synthetic, local only.';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    null,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  const stream = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`;
  objects[3] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  let out = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

/** The case document the envelope signs: uploaded as the browser does (upload ticket, PUT, complete). */
async function caseDocument(title) {
  const docs = await get(WORKER, `/documents?subjectType=casework.service-case&subjectId=${CASE_ID}`);
  const mine = docs.filter((d) => d.title === title);
  const found = mine.find((d) => d.completed && d.scanStatus === 'clean');
  if (found) return found.id;
  // An earlier run's upload that never completed (on 2026-11-09 the local object store had no
  // bucket, so the API could not read the file back): try completing it rather than adding another.
  const pending = mine.find((d) => !d.completed);
  if (pending) {
    const done = await post(WORKER, `/documents/${pending.id}/complete`);
    if (done.scanStatus !== 'clean')
      throw new Error(`Document ${pending.id} scan status is ${done.scanStatus}, not clean`);
    return pending.id;
  }
  const file = pdf();
  const ticket = await post(WORKER, '/documents/upload-requests', {
    categoryKey: 'case-records',
    subjectType: 'casework.service-case',
    subjectId: CASE_ID,
    title,
    contentType: 'application/pdf',
    sizeBytes: file.length,
  });
  const put = await fetch(ticket.uploadUrl, {
    method: 'PUT',
    headers: { 'content-type': 'application/pdf' },
    body: file,
  });
  if (!put.ok) throw new Error(`Upload to the local object store failed: ${put.status}`);
  const done = await post(WORKER, `/documents/${ticket.document.id}/complete`);
  if (done.scanStatus !== 'clean')
    throw new Error(`Document ${ticket.document.id} scan status is ${done.scanStatus}, not clean`);
  return ticket.document.id;
}

/**
 * An envelope on SVC-26-00001 for the child, signed in person by the parent (typed, photo ID), then
 * executed by the case's own supervisor from the Approvals list (the certificate needs `executed`).
 */
async function esign() {
  const title = `SYN SCN e-signature envelope${SUFFIX}`;
  const c = await get(WORKER, `/casework/cases/${CASE_ID}`);
  const child = c.members.find((m) => m.roles.includes('child'));
  const parent = c.members.find((m) => m.roles.includes('parent'));
  const signerName = `${parent.person.givenName} ${parent.person.familyName}`;
  const list = await get(WORKER, `/esign/cases/${CASE_ID}/envelopes`);
  let env = list.envelopes.find((e) => e.title === title && e.status !== 'voided');
  const steps = [];
  if (!env) {
    const documentId = await caseDocument('SYN SCN document to sign');
    env = await post(WORKER, `/esign/cases/${CASE_ID}/envelopes`, {
      documentId,
      childPersonId: child.personId,
      title,
      signers: [{ role: 'parent', name: signerName, personId: parent.personId, delivery: 'in-person' }],
    });
    steps.push('created');
  }
  if (env.status === 'draft') {
    env = await post(WORKER, `/esign/envelopes/${env.id}/transitions/send`);
    steps.push('sent');
  }
  if (env.status === 'out-for-signature') {
    const signers = (await get(WORKER, `/esign/cases/${CASE_ID}/envelopes`)).envelopes.find(
      (e) => e.id === env.id,
    ).signers;
    for (const s of signers.filter((x) => x.status === 'pending'))
      env = await post(WORKER, `/esign/envelopes/${env.id}/signers/${s.id}/sign`, {
        method: 'typed',
        typedName: s.name,
        identityCheck: 'photo-id',
        attested: true,
      });
    steps.push('signed');
  }
  const result = { envelopeId: env.id, documentId: env.documentId, steps };
  if (env.status === 'signed') {
    // The case's own supervisor decides; the approver also needs esign.envelope.execute.
    try {
      result.executedBy = await approve(
        ['syn.director', 'syn.supervisor'],
        'esign.execution',
        [env.id, CASE_ID],
        'SYN SCN executed',
      );
      steps.push('executed');
    } catch (err) {
      result.executionRefused = err.message;
    }
  }
  const after = (await get(WORKER, `/esign/cases/${CASE_ID}/envelopes`)).envelopes.find(
    (e) => e.id === env.id,
  );
  result.status = after.status;
  return result;
}

/** AFCARS, NYTD and the QA cycle together. */
async function reporting() {
  return { afcars: await afcars(), nytd: await nytd(), qa: await qaCycle() };
}

export { afcars, esign, nytd, qaCycle, reporting };
