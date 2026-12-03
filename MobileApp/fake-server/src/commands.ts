import { createHash, randomBytes } from 'node:crypto';
import type { CaseKind, CommandEnvelope, CommandResult } from '../../src/core/api/types';
import {
  ConcurrencyConflictError,
  DomainError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../src/core/shared';
import { MESSAGES, draftFromNote, parseBody, validateDraft } from '../../src/core/domain/contact-note-rules';
import { ContactReviseBody, richNoteText, type ContactBody } from '../../src/core/domain/contact-note-schema';
import { toZonedIso } from '../../src/core/util/time';
import { UUID_RE } from '../../src/core/util/ids';
import { requiredContactFields } from './codes';
import { caseContacts, findCase, mayWrite } from './views';
import { nextNumber, type FakeCase, type FakeContact, type FakeState, type FakeUser } from './state';

export interface CommandContext {
  state: FakeState;
  user: FakeUser;
  deviceId: string | null;
  correlationId: string;
  now: number;
  /** Absolute origin for upload URLs, e.g. http://10.0.2.2:4400 */
  origin: string;
}

/** Returns the `record` of an applied result. Throw a CCWIS DomainError to refuse. */
export type FakeCommandHandler = (ctx: CommandContext, env: CommandEnvelope, c: FakeCase | null) => Record<string, unknown> & { id: string; version: number };

export const handlers = new Map<string, FakeCommandHandler>();

/** Other features register their command types here (assessments, body diagrams, safety, ...). */
export function registerCommand(type: string, h: FakeCommandHandler): void {
  handlers.set(type, h);
}

function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object')
    return `{${Object.keys(v as object)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  return JSON.stringify(v ?? null);
}

export function payloadHash(env: CommandEnvelope): string {
  return createHash('sha256')
    .update(stable({ type: env.type, caseRef: env.caseRef, recordId: env.recordId, baseVersion: env.baseVersion, payload: env.payload }))
    .digest('hex');
}

function errorBody(e: DomainError, correlationId: string) {
  return { code: e.code, message: e.message, details: [...e.details], correlationId };
}

function audit(ctx: CommandContext, action: string, entityType: string, entityId: string, detail?: unknown) {
  ctx.state.audit.push({
    at: new Date(ctx.now).toISOString(),
    userId: ctx.user.id,
    deviceId: ctx.deviceId,
    correlationId: ctx.correlationId,
    action,
    entityType,
    entityId,
    ...(detail === undefined ? {} : { detail }),
  });
  if (ctx.state.audit.length > 5000) ctx.state.audit.splice(0, ctx.state.audit.length - 5000);
}

/** One command, committed on its own (API contract §8.3). */
export function runCommand(ctx: CommandContext, env: CommandEnvelope): CommandResult {
  const s = ctx.state;
  const commandId = env?.commandId;
  if (typeof commandId !== 'string' || !UUID_RE.test(commandId) || typeof env.type !== 'string')
    return {
      commandId: String(commandId ?? ''),
      result: 'rejected',
      error: errorBody(new ValidationError('The command envelope is not valid.'), ctx.correlationId),
    };
  const hash = payloadHash(env);
  const seen = s.commands[commandId];
  if (seen) {
    if (seen.payloadHash === hash) return { ...(seen.result as CommandResult), commandId, result: 'duplicate' };
    return {
      commandId,
      result: 'rejected',
      error: {
        code: 'IDEMPOTENCY_MISMATCH',
        message: 'This command id was already used for different content.',
        details: [],
        correlationId: ctx.correlationId,
      },
    };
  }
  for (const dep of env.dependsOn ?? []) {
    const d = s.commands[dep];
    if (!d) return { commandId, result: 'dependency-pending' };
  }
  if (s.switches.serverErrors)
    return {
      commandId,
      result: 'retry',
      error: { code: 'INTERNAL', message: 'Something went wrong. Quote the reference to support.', details: [], correlationId: ctx.correlationId },
    };

  let c: FakeCase | null = null;
  if (env.caseRef) {
    c = findCase(s, env.caseRef.kind, env.caseRef.id) ?? null;
    if (!c) return { commandId, result: 'not-found', error: errorBody(new NotFoundError('Case not found.'), ctx.correlationId) };
    if (!mayWrite(c, ctx.user.id)) {
      audit(ctx, 'mobile.exception-queued', 'mobile-command', commandId, { type: env.type, reason: 'access-lost' });
      return {
        commandId,
        result: 'forbidden',
        reason: 'access-lost',
        error: errorBody(new ForbiddenError('You no longer have access to this case.'), ctx.correlationId),
      };
    }
  }
  const handler = handlers.get(env.type);
  if (!handler)
    return {
      commandId,
      result: 'rejected',
      error: {
        code: 'UNSUPPORTED_COMMAND',
        message: `The fake server does not handle ${env.type} yet.`,
        details: [],
        correlationId: ctx.correlationId,
      },
    };
  if (s.switches.refuseNextNote && (env.type === 'contact.record' || env.type === 'contact.update')) {
    s.switches.refuseNextNote = false;
    return {
      commandId,
      result: 'rejected',
      error: errorBody(
        new ValidationError('Fill in the required fields of the note.', [{ field: 'notes', code: 'REQUIRED', message: 'Write the notes.' }]),
        ctx.correlationId,
      ),
    };
  }
  // Each command is its own transaction: work on a copy, keep it only on success.
  const snapshot = JSON.stringify(s);
  try {
    const record = handler(ctx, env, c);
    const result: CommandResult = { commandId, result: 'applied', record };
    s.commands[commandId] = { commandId, userId: ctx.user.id, payloadHash: hash, result, at: new Date(ctx.now).toISOString() };
    audit(ctx, `mobile.${env.type}`, env.caseRef?.kind ?? 'none', env.caseRef?.id ?? record.id, {
      recordId: record.id,
      capturedAt: env.capturedAt,
      deviceClockOffsetMs: env.deviceClockOffsetMs,
    });
    return result;
  } catch (e) {
    Object.assign(s, JSON.parse(snapshot));
    if (e instanceof DomainError) {
      const kind =
        e.category === 'conflict'
          ? 'conflict'
          : e.category === 'forbidden'
            ? 'forbidden'
            : e.category === 'not-found'
              ? 'not-found'
              : e.category === 'internal'
                ? 'retry'
                : 'rejected';
      return { commandId, result: kind, error: errorBody(e, ctx.correlationId) };
    }
    return {
      commandId,
      result: 'retry',
      error: { code: 'INTERNAL', message: 'Something went wrong. Quote the reference to support.', details: [], correlationId: ctx.correlationId },
    };
  }
}

// ----- contact notes (contact.record, contact.update, contact.revise) ------------------------------

const EDIT_WINDOW_HOURS = 24;

function memberIds(c: FakeCase): Set<string> {
  return new Set(c.people.map((p) => p.personId));
}

function codes(s: FakeState) {
  const of = (key: string) => s.referenceData.find((t) => t.key === key)?.values.map((v) => v.key);
  return {
    'contact-type': of('contact-type'),
    'contact-purpose': of('contact-purpose'),
    'contact-location': of('contact-location'),
    'contact-direction': of('contact-direction'),
  };
}

/** CCWIS checks in order and stops at the first group (contact.service.ts validate). */
function validateContact(ctx: CommandContext, c: FakeCase, kind: CaseKind, raw: unknown): ContactBody {
  const parsed = parseBody(kind, raw);
  if (!parsed.ok) throw new ValidationError('The note is not valid.', parsed.errors);
  const body = parsed.body;
  const narrative = 'narrative' in body ? (body.narrative ?? '') : '';
  const draft = draftFromNote({
    type: body.type,
    purposes: body.purposes ?? [],
    occurredAt: body.occurredAt,
    endedAt: body.endedAt ?? null,
    location: body.location ?? null,
    locationCode: body.locationCode ?? null,
    direction: body.direction ?? null,
    completed: body.completed ?? true,
    participantPersonIds: body.participantPersonIds,
    subjectPersonIds: body.subjectPersonIds ?? [],
    otherPersons: body.otherPersons ?? [],
    childSeenAlone: body.childSeenAlone ?? false,
    inResidence: 'inResidence' in body ? body.inResidence : undefined,
    travelMinutes: body.travelMinutes ?? null,
    narrative: body.notes ? richNoteText(body.notes) : narrative,
    notes: body.notes ?? null,
  });
  // `completed` absent in the body means "completed" on the server; only flag it when required and absent.
  if (body.completed === undefined) draft.completed = null;
  const errors = validateDraft(draft, {
    kind,
    required: requiredContactFields(),
    now: ctx.now,
    memberIds: memberIds(c),
    reportReceivedAt: c.reportReceivedAt,
    codes: codes(ctx.state),
  });
  if (errors.length === 0) return body;
  const unknown = errors.filter((e) => e.code === 'UNKNOWN_CODE');
  if (unknown.length) throw new ValidationError(unknown[0]!.message, unknown);
  const required = errors.filter((e) => e.code === 'REQUIRED');
  if (required.length) throw new ValidationError(MESSAGES.requiredSummary, required);
  const first = errors[0]!;
  if (first.code === 'NOT_ON_CASE') throw new ValidationError(MESSAGES.notOnCase);
  throw new ValidationError(first.message, [first]);
}

function columns(body: ContactBody, kind: CaseKind) {
  const narrative = body.notes ? richNoteText(body.notes) : 'narrative' in body ? (body.narrative ?? '') : '';
  return {
    type: body.type,
    purposes: [...(body.purposes ?? [])],
    occurredAt: body.occurredAt,
    endedAt: body.endedAt ?? null,
    location: body.location ?? null,
    locationCode: body.locationCode ?? null,
    direction: body.direction ?? null,
    completed: body.completed ?? true,
    travelMinutes: body.travelMinutes ?? null,
    participantPersonIds: [...body.participantPersonIds],
    subjectPersonIds: [...(body.subjectPersonIds ?? [])],
    otherPersons: (body.otherPersons ?? []).map((o) => ({ name: o.name, ...(o.role ? { role: o.role } : {}) })),
    childSeenAlone: body.childSeenAlone ?? false,
    inResidence: kind === 'service' && 'inResidence' in body ? (body.inResidence ?? false) : false,
    narrative,
    notes: body.notes ?? null,
  };
}

function bumpCase(c: FakeCase) {
  c.version += 1;
}

registerCommand('contact.record', (ctx, env, c) => {
  if (!c || !env.caseRef) throw new ValidationError('A contact needs a case.');
  const s = ctx.state;
  const id = env.recordId;
  if (!id || !UUID_RE.test(id)) throw new ValidationError('The contact id is not valid.');
  if (s.contacts.some((x) => x.id === id)) throw new ValidationError('A contact with this id already exists.');
  const body = validateContact(ctx, c, c.kind, env.payload);
  const at = toZonedIso(ctx.now, s.timeZone);
  const row: FakeContact = {
    id,
    caseKind: c.kind,
    caseId: c.id,
    contactNumber: `CN-${String(nextNumber(s, 'contact')).padStart(6, '0')}`,
    ...columns(body, c.kind),
    source: c.kind === 'cps' ? 'cps' : 'service-case',
    pinned: false,
    createdAt: at,
    createdBy: ctx.user.id,
    updatedAt: at,
    version: 0,
    editableUntil: toZonedIso(ctx.now + EDIT_WINDOW_HOURS * 3_600_000, s.timeZone),
    addendumOf: null,
    deleted: false,
  };
  s.contacts.push(row);
  bumpCase(c);
  return { id: row.id, version: row.version, contactNumber: row.contactNumber ?? undefined };
});

function existingNote(s: FakeState, c: FakeCase, id: string | null): FakeContact {
  const row = s.contacts.find((x) => x.id === id && x.caseId === c.id && !x.deleted);
  if (!row || row.addendumOf) throw new NotFoundError('Contact note not found on this case.');
  return row;
}

registerCommand('contact.update', (ctx, env, c) => {
  if (!c) throw new ValidationError('A contact needs a case.');
  const row = existingNote(ctx.state, c, env.recordId);
  if (env.baseVersion !== null && env.baseVersion !== row.version)
    throw new ConcurrencyConflictError('Someone else changed this contact note since you opened it. Reload and try again.', [
      { field: 'If-Match', code: 'STALE_VERSION', message: `You sent version ${env.baseVersion}; it is now ${row.version}` },
    ]);
  if (row.createdBy !== ctx.user.id || Date.parse(row.editableUntil) <= ctx.now)
    throw new ValidationError('This note can no longer be changed. Add an addendum instead.', [
      { field: 'contactId', code: 'NOT_EDITABLE', message: 'Add an addendum instead.' },
    ]);
  const body = validateContact(ctx, c, c.kind, env.payload);
  Object.assign(row, columns(body, c.kind), { updatedAt: toZonedIso(ctx.now, ctx.state.timeZone), version: row.version + 1 });
  bumpCase(c);
  return { id: row.id, version: row.version, contactNumber: row.contactNumber ?? undefined };
});

registerCommand('contact.revise', (ctx, env, c) => {
  if (!c) throw new ValidationError('A contact needs a case.');
  const parsed = ContactReviseBody.safeParse(env.payload);
  if (!parsed.success)
    throw new ValidationError(
      'The addendum is not valid.',
      parsed.error.issues.map((i) => ({ field: String(i.path[0] ?? 'narrative'), code: 'INVALID', message: i.message })),
    );
  const s = ctx.state;
  const row = s.contacts.find((x) => x.id === env.recordId && x.caseId === c.id && !x.deleted);
  if (!row) throw new ValidationError('Contact not found on this case.', [{ field: 'contactId', code: 'NOT_FOUND', message: 'Contact not found on this case.' }]);
  if (row.addendumOf)
    throw new ValidationError('Add to the original contact instead.', [{ field: 'contactId', code: 'ADDENDUM', message: 'Add to the original contact instead.' }]);
  const at = toZonedIso(ctx.now, s.timeZone);
  if (Date.parse(row.editableUntil) > ctx.now && row.createdBy === ctx.user.id) {
    Object.assign(row, { narrative: parsed.data.narrative, notes: null, updatedAt: at, version: row.version + 1 });
    bumpCase(c);
    return { id: row.id, version: row.version, mode: 'edited' };
  }
  const addendum: FakeContact = {
    ...row,
    id: randomUuid(),
    contactNumber: null,
    notes: null,
    pinned: false,
    narrative: parsed.data.narrative,
    editableUntil: at,
    addendumOf: row.id,
    createdBy: ctx.user.id,
    createdAt: at,
    updatedAt: at,
    version: 0,
  };
  s.contacts.push(addendum);
  // The parent note's view changes (it lists its addenda), so its version moves for the changes feed.
  row.version += 1;
  bumpCase(c);
  return { id: row.id, version: row.version, mode: 'addendum', addendumId: addendum.id };
});

// ----- audit (record.viewed, ui.event) -------------------------------------------------------------

const auditOnly: FakeCommandHandler = (ctx, env) => {
  const p = (env.payload ?? {}) as { entityType?: string; entityId?: string; event?: string; at?: string };
  if (!p.entityType || !p.entityId || !p.event) throw new ValidationError('An audit event needs entityType, entityId and event.');
  audit(ctx, `mobile.${p.event}`, p.entityType, p.entityId, { at: p.at });
  return { id: p.entityId, version: 0 };
};
registerCommand('record.viewed', auditOnly);
registerCommand('ui.event', auditOnly);

// ----- files (file.attach, file.complete; API contract §9) ------------------------------------------

export const ACCEPTED_CONTENT_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
];
/** Video and audio wait for server change C7; the fake server accepts them so the device flow can be built. */
export const C7_CONTENT_TYPES = ['video/mp4', 'video/quicktime', 'audio/mp4', 'audio/m4a', 'audio/aac', 'audio/mpeg'];
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const UPLOAD_URL_SECONDS = 300;

export function uploadUrl(ctx: Pick<CommandContext, 'state' | 'now' | 'origin'>, documentId: string): { uploadUrl: string; expiresInSeconds: number } {
  const doc = ctx.state.documents[documentId];
  if (!doc) throw new NotFoundError('Document not found.');
  doc.uploadToken = randomBytes(16).toString('hex');
  doc.uploadExpiresAt = new Date(ctx.now + UPLOAD_URL_SECONDS * 1000).toISOString();
  return { uploadUrl: `${ctx.origin}/__upload/${documentId}?token=${doc.uploadToken}`, expiresInSeconds: UPLOAD_URL_SECONDS };
}

registerCommand('file.attach', (ctx, env) => {
  const p = (env.payload ?? {}) as Record<string, unknown>;
  const need = ['subjectType', 'subjectId', 'category', 'title', 'fileName', 'contentType', 'sha256'];
  const missing = need.filter((k) => typeof p[k] !== 'string' || !(p[k] as string).length);
  if (missing.length || typeof p['sizeBytes'] !== 'number')
    throw new ValidationError(
      'The file details are not complete.',
      [...missing, ...(typeof p['sizeBytes'] !== 'number' ? ['sizeBytes'] : [])].map((field) => ({
        field,
        code: 'REQUIRED',
        message: 'Required.',
      })),
    );
  const contentType = p['contentType'] as string;
  if (![...ACCEPTED_CONTENT_TYPES, ...C7_CONTENT_TYPES].includes(contentType))
    throw new ValidationError('This kind of file cannot be attached.', [
      { field: 'contentType', code: 'UNSUPPORTED_TYPE', message: 'Attach a PDF, JPEG, PNG or DOCX file.' },
    ]);
  const size = p['sizeBytes'] as number;
  if (size <= 0 || size > MAX_FILE_BYTES)
    throw new ValidationError('The file is too large.', [{ field: 'sizeBytes', code: 'TOO_LARGE', message: 'Files can be up to 25 MB.' }]);
  const id = env.recordId && UUID_RE.test(env.recordId) ? env.recordId : randomUuid();
  if (ctx.state.documents[id]) throw new ValidationError('A document with this id already exists.');
  ctx.state.documents[id] = {
    id,
    userId: ctx.user.id,
    subjectType: p['subjectType'] as string,
    subjectId: p['subjectId'] as string,
    category: p['category'] as string,
    title: p['title'] as string,
    fileName: p['fileName'] as string,
    contentType,
    sizeBytes: size,
    sha256: (p['sha256'] as string).toLowerCase(),
    uploaded: null,
    complete: false,
    uploadToken: '',
    uploadExpiresAt: '',
    createdAt: new Date(ctx.now).toISOString(),
  };
  const url = uploadUrl(ctx, id);
  return { id, version: 0, documentId: id, ...url };
});

registerCommand('file.complete', (ctx, env) => {
  const p = (env.payload ?? {}) as { documentId?: string };
  const doc = p.documentId ? ctx.state.documents[p.documentId] : undefined;
  if (!doc) throw new NotFoundError('Document not found.');
  if (doc.complete) {
    // "Already complete" with the same SHA-256 counts as success (API contract §8.2).
    return { id: doc.id, version: 1, documentId: doc.id, sha256: doc.sha256 };
  }
  if (!doc.uploaded)
    throw new ValidationError('The file has not been uploaded yet.', [{ field: 'documentId', code: 'NOT_UPLOADED', message: 'Upload the file first.' }]);
  if (doc.uploaded.sha256 !== doc.sha256 || doc.uploaded.sizeBytes !== doc.sizeBytes)
    throw new ValidationError('The uploaded file does not match.', [
      { field: 'sha256', code: 'HASH_MISMATCH', message: 'The uploaded file differs from the one declared. Upload it again.' },
    ]);
  doc.complete = true;
  return { id: doc.id, version: 1, documentId: doc.id, sha256: doc.sha256 };
});

export function randomUuid(): string {
  const b = randomBytes(16);
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = b.toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export { caseContacts };
