// Existing CCWIS document routes the app calls online (MOB-BRF-03, MOB-SUM-02; API contract §13).
import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { registerRaw, registerRoute, uploadedBytes, type StandInResponse } from '../hooks';
import { registerSeed } from '../seed';
import type { StandInDocument, StandInState, StandInUser } from '../state';
import { mayRead } from '../views';

/**
 * GET /documents?subjectType=&subjectId= and GET /documents/:id/download, with CCWIS's checks in its
 * order (SourceCode/apps/api/src/modules/documents/internal/documents.controller.ts:106 and :212;
 * document-access.ts; subject-access.ts). The presigned download URL is emulated at /__download/.
 */

export const URL_TTL_SECONDS = 300; // documents.controller.ts:36
const LIST_LIMIT = 200;
const SUBJECT_TYPE_RE = /^[a-z][a-z0-9_.-]*$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LEVELS = ['none', 'read', 'use', 'full'];

const satisfies = (granted: string | undefined, level: 'read' | 'use') => LEVELS.indexOf(granted ?? 'none') >= LEVELS.indexOf(level);
/** `documents.category-<key>.access` (authz.api.ts:44). */
const categoryPermission = (key: string) => `documents.category-${key}.access`;
export const canReadCategory = (u: StandInUser, key: string) => satisfies(u.permissions[categoryPermission(key)], 'read');

function error(status: number, code: string, message: string, correlationId: string, details: object[] = []): StandInResponse {
  return { status, body: { code, message, details, correlationId } };
}

/** May the user read this record (subject-access.ts assertCanRead)? Unknown types are refused. */
function subjectAccess(s: StandInState, u: StandInUser, type: string, id: string): 'ok' | 'forbidden' | 'not-found' {
  const readable = s.cases.filter((c) => mayRead(c, u.id));
  switch (type) {
    case 'investigation.case':
      return readable.some((c) => c.kind === 'cps' && c.id === id) ? 'ok' : 'not-found';
    case 'casework.service-case':
      return readable.some((c) => c.kind === 'service' && c.id === id) ? 'ok' : 'not-found';
    case 'person.person':
      return readable.some((c) => c.people.some((p) => p.personId === id)) ? 'ok' : 'not-found';
    case 'investigation.contact':
    case 'casework.contact': {
      const kind = type === 'investigation.contact' ? 'cps' : 'service';
      return s.contacts.some((n) => n.id === id && n.caseKind === kind && !n.deleted && readable.some((c) => c.kind === kind && c.id === n.caseId))
        ? 'ok'
        : 'not-found';
    }
    default:
      return 'forbidden';
  }
}

const SUBJECT_REFUSED = 'Documents are not available for this kind of record.';
const RECORD_NOT_FOUND = 'Record not found';

function scanStatus(d: StandInDocument): 'pending' | 'clean' | 'infected' {
  return d.scanStatus ?? (d.complete ? 'clean' : 'pending');
}

/** CCWIS's document view (document-access.ts toView) with `completed` and `holds` (controller :130). */
function view(d: StandInDocument) {
  return {
    id: d.id,
    version: 1,
    title: d.title,
    categoryKey: d.category,
    subjectType: d.subjectType,
    subjectId: d.subjectId,
    contentType: d.contentType,
    scanStatus: scanStatus(d),
    sha256: d.complete ? (d.uploaded?.sha256 ?? d.sha256) : null,
    currentVersion: 1,
    indexFields: null,
    createdAt: d.createdAt,
    links: { self: `/api/v1/documents/${d.id}`, download: `/api/v1/documents/${d.id}/download` },
    completed: d.complete,
    holds: [],
  };
}

const sign = (id: string, expires: number) => createHash('sha256').update(`${id}.${expires}.stand-in-download`).digest('hex');

registerRoute((s, req, now) => {
  if (req.method !== 'GET') return undefined;
  const u = req.user;
  const mayReadDocuments = satisfies(u.permissions['documents.document.read'], 'read');

  if (req.path === '/documents') {
    if (!mayReadDocuments) return error(403, 'FORBIDDEN', 'You do not have permission for this.', req.correlationId);
    const type = req.query.get('subjectType') ?? '';
    const id = req.query.get('subjectId') ?? '';
    if (!SUBJECT_TYPE_RE.test(type) || !UUID_RE.test(id))
      return error(422, 'VALIDATION_FAILED', 'The request is not valid.', req.correlationId, [
        ...(!SUBJECT_TYPE_RE.test(type) ? [{ field: 'subjectType', code: 'INVALID', message: 'Invalid' }] : []),
        ...(!UUID_RE.test(id) ? [{ field: 'subjectId', code: 'INVALID', message: 'Invalid uuid' }] : []),
      ]);
    const access = subjectAccess(s, u, type, id);
    if (access === 'forbidden') return error(403, 'FORBIDDEN', SUBJECT_REFUSED, req.correlationId);
    if (access === 'not-found') return error(404, 'NOT_FOUND', RECORD_NOT_FOUND, req.correlationId);
    const expired = now - URL_TTL_SECONDS * 1000;
    const rows = Object.values(s.documents)
      .filter((d) => d.subjectType === type && d.subjectId === id)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, LIST_LIMIT)
      // CPS-039: an upload that never arrived is left out once its link expired.
      .filter((d) => canReadCategory(u, d.category) && (d.complete || Date.parse(d.createdAt) > expired));
    return { status: 200, body: rows.map(view) as unknown as object };
  }

  const hit = /^\/documents\/([^/]+)\/download$/.exec(req.path);
  if (hit) {
    if (!mayReadDocuments) return error(403, 'FORBIDDEN', 'You do not have permission for this.', req.correlationId);
    const id = hit[1]!;
    if (!UUID_RE.test(id)) return error(400, 'BAD_REQUEST', 'Validation failed (uuid is expected)', req.correlationId);
    const d = s.documents[id];
    if (!d) return error(404, 'NOT_FOUND', 'Document not found', req.correlationId);
    if (!canReadCategory(u, d.category)) return error(403, 'FORBIDDEN', 'You do not have access to this document category.', req.correlationId);
    const access = subjectAccess(s, u, d.subjectType, d.subjectId);
    if (access === 'forbidden') return error(403, 'FORBIDDEN', SUBJECT_REFUSED, req.correlationId);
    if (access === 'not-found') return error(404, 'NOT_FOUND', RECORD_NOT_FOUND, req.correlationId);
    if (scanStatus(d) !== 'clean')
      return error(409, 'VERSION_CONFLICT', 'This document is still being checked for viruses. Try again shortly.', req.correlationId);
    const expires = now + URL_TTL_SECONDS * 1000;
    return { status: 200, body: { url: `${req.origin}/__download/${d.id}?expires=${expires}&sig=${sign(d.id, expires)}`, expiresInSeconds: URL_TTL_SECONDS } };
  }
  return undefined;
});

/** The object store's presigned GET: no bearer token; the signature and expiry are checked. */
registerRaw('/__download/', (s, req, now): StandInResponse => {
  if (req.method !== 'GET') return { status: 405 };
  const id = req.url.pathname.slice('/__download/'.length);
  const expires = Number(req.url.searchParams.get('expires'));
  if (req.url.searchParams.get('sig') !== sign(id, expires)) return { status: 403, headers: { 'content-type': 'text/plain' }, body: 'Download URL not valid.' };
  if (!(expires > now)) return { status: 403, headers: { 'content-type': 'text/plain' }, body: 'Download URL expired.' };
  const d = s.documents[id];
  const bytes = d ? documentBytes(s, id) : null;
  if (!d || !bytes) return { status: 404, headers: { 'content-type': 'text/plain' }, body: 'The file is not in the store.' };
  return { status: 200, headers: { 'content-type': d.contentType, 'content-length': String(bytes.byteLength) }, body: bytes };
});

/** Uploaded bytes (memory only), else the seeded synthetic file. */
function documentBytes(s: StandInState, id: string): Uint8Array | null {
  const up = uploadedBytes.get(id);
  if (up) return up;
  const seeded = (s.records['document-blobs'] as Record<string, string> | undefined)?.[id];
  return seeded ? new Uint8Array(Buffer.from(seeded, 'base64')) : null;
}

// ----- synthetic documents and permissions (MOB-SEC-12: no real data) ----------------------------------

/** A one-page PDF with a title and a "synthetic" line. */
export function syntheticPdf(title: string): Uint8Array {
  const esc = (t: string) => t.replace(/[\\()]/g, (c) => `\\${c}`);
  const content = `BT /F1 18 Tf 72 720 Td (${esc(title)}) Tj /F1 12 Tf 0 -28 Td (Synthetic document for testing. Not real case data.) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(out, 'latin1'));
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (const x of b) c = CRC_TABLE[(c ^ x) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A small RGB gradient PNG (a stand-in for a photo). */
export function syntheticPng(width: number, height: number, hue: [number, number, number]): Uint8Array {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 3 + 1)] = 0;
    for (let x = 0; x < width; x++) {
      const o = y * (width * 3 + 1) + 1 + x * 3;
      const t = (x + y) / (width + height);
      raw[o] = Math.round(hue[0] * t + 230 * (1 - t));
      raw[o + 1] = Math.round(hue[1] * t + 230 * (1 - t));
      raw[o + 2] = Math.round(hue[2] * t + 230 * (1 - t));
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  return new Uint8Array(
    Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]),
  );
}

const ALL_CATEGORIES = ['case-records', 'signed-agreements', 'court', 'medical', 'education', 'purchase-invoices'];

registerSeed((s, now, ids) => {
  // Category access (authz.api.ts:44). The second worker has no court or person-photo access, so
  // the category filter and the photo fallback can be tried with that account.
  for (const u of s.users) {
    u.permissions['documents.document.read'] ??= 'read';
    const worker2 = u.username === 'worker2';
    for (const key of ALL_CATEGORIES) if (!(worker2 && key === 'court')) u.permissions[categoryPermission(key)] ??= 'use';
    if (!worker2) u.permissions[categoryPermission('person-photo')] ??= 'read';
  }

  const blobs = (s.records['document-blobs'] ??= {}) as Record<string, string>;
  const owner = s.users[0]?.id ?? 'system';
  const add = (subjectType: string, subjectId: string, category: string, title: string, contentType: string, bytes: Uint8Array, ageDays: number, scan?: StandInDocument['scanStatus']) => {
    const id = ids.id();
    const sha = createHash('sha256').update(bytes).digest('hex');
    const at = ids.iso(now - ageDays * 86_400_000);
    s.documents[id] = {
      id,
      userId: owner,
      subjectType,
      subjectId,
      category,
      title,
      fileName: title,
      contentType,
      sizeBytes: bytes.byteLength,
      sha256: sha,
      uploaded: { sha256: sha, sizeBytes: bytes.byteLength, at },
      complete: true,
      uploadToken: '',
      uploadExpiresAt: at,
      createdAt: at,
      ...(scan ? { scanStatus: scan } : {}),
    };
    blobs[id] = Buffer.from(bytes).toString('base64');
    return id;
  };

  s.cases.forEach((c, i) => {
    const subject = c.kind === 'cps' ? 'investigation.case' : 'casework.service-case';
    add(subject, c.id, 'signed-agreements', 'Safety plan, signed', 'application/pdf', syntheticPdf('Safety plan, signed'), 20 + i);
    add(subject, c.id, 'education', 'School attendance letter', 'application/pdf', syntheticPdf('School attendance letter'), 12 + i);
    add(subject, c.id, 'case-records', 'Home exterior', 'image/png', syntheticPng(160, 120, [26, 68, 128]), 9 + i);
    add(subject, c.id, 'court', 'Court order', 'application/pdf', syntheticPdf('Court order'), 5 + i);
    if (i === 0) add(subject, c.id, 'case-records', 'Medical release (being checked)', 'application/pdf', syntheticPdf('Medical release'), 0, 'pending');
  });

  // Person photos (increment 214) for the first person of the first two cases.
  for (const c of s.cases.slice(0, 2)) {
    const p = c.people[0];
    if (!p || p.photoDocumentId) continue;
    const photo = add('person.person', p.personId, 'person-photo', 'Person photo', 'image/png', syntheticPng(96, 120, [216, 57, 51]), 30);
    for (const other of s.cases) {
      other.people = other.people.map((x) => (x.personId === p.personId ? { ...x, photoDocumentId: photo } : x));
    }
  }
});
