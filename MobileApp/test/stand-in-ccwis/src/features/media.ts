// Stand-in CCWIS handlers for the media feature (MOB-ATT-02, MOB-ATT-07; API contract §8.2, §9).
import { ForbiddenError, NotFoundError, ValidationError } from '../../../../src/core/shared';
import { FileAnnotateBody } from '../../../../src/features/media/annotations';
import { handlers, registerCommand, type StandInCommandHandler } from '../commands';
import { findCase } from '../views';
import type { StandInState } from '../state';

/**
 * Subject types documents attach to (Code: SourceCode/apps/api/src/modules/documents/documents.api.ts
 * DOCUMENT_SUBJECTS). A type without a read rule is refused, with CCWIS's message
 * (documents/internal/subject-access.ts:47).
 */
export const DOCUMENT_SUBJECT_TYPES = [
  'intake.report',
  'investigation.case',
  'casework.service-case',
  'person.person',
  'investigation.contact',
  'casework.contact',
  'casework.living-arrangement',
  'finance.pa-payment',
  'finance.provider-account',
  'finance.purchase-authorization',
  'casework.gap-application',
  'finance.subsidy-agreement',
] as const;

const CATEGORY_RE = /^[a-z][a-z0-9-]*$/;
const RECORD_NOT_FOUND = 'Record not found';

function records(s: StandInState, collection: string): Record<string, unknown> {
  return (s.records[collection] ??= {});
}

/**
 * file.attach, with the checks CCWIS's upload request makes before it issues a URL
 * (documents.controller.ts:26–35 and the upload handler): category key, title 1–200, a subject type
 * with a read rule, and a subject the user can read on this case. The file facts are then checked by
 * the base handler in ../commands.ts.
 */
const baseAttach = handlers.get('file.attach') as StandInCommandHandler;
registerCommand('file.attach', (ctx, env, c) => {
  const p = (env.payload ?? {}) as Record<string, unknown>;
  const problems: { field: string; code: string; message: string }[] = [];
  if (typeof p['category'] !== 'string' || !CATEGORY_RE.test(p['category'])) problems.push({ field: 'category', code: 'INVALID', message: 'Choose a category.' });
  const title = typeof p['title'] === 'string' ? p['title'].trim() : '';
  if (!title || title.length > 200) problems.push({ field: 'title', code: title ? 'TOO_LONG' : 'REQUIRED', message: 'Enter a title of up to 200 characters.' });
  if (p['indexFields'] !== undefined && (typeof p['indexFields'] !== 'object' || p['indexFields'] === null || Array.isArray(p['indexFields'])))
    problems.push({ field: 'indexFields', code: 'INVALID', message: 'Index fields must be an object.' });
  if (problems.length) throw new ValidationError('The file details are not valid.', problems);

  const subjectType = String(p['subjectType'] ?? '');
  const subjectId = String(p['subjectId'] ?? '');
  if (!(DOCUMENT_SUBJECT_TYPES as readonly string[]).includes(subjectType)) throw new ForbiddenError('Documents are not available for this kind of record.');
  if (c) {
    const s = ctx.state;
    const ok = (() => {
      switch (subjectType) {
        case 'investigation.contact':
        case 'casework.contact': {
          if ((subjectType === 'investigation.contact') !== (c.kind === 'cps')) return false;
          return s.contacts.some((n) => n.id === subjectId && n.caseKind === c.kind && n.caseId === c.id && !n.deleted);
        }
        case 'investigation.case':
          return c.kind === 'cps' && subjectId === c.id;
        case 'casework.service-case':
          return c.kind === 'service' && subjectId === c.id;
        case 'person.person':
          return c.people.some((x) => x.personId === subjectId);
        default:
          return true;
      }
    })();
    if (!ok) throw new NotFoundError(RECORD_NOT_FOUND);
  }
  const record = baseAttach(ctx, env, c);
  if (p['indexFields']) records(ctx.state, 'document-index-fields')[record.id] = p['indexFields'];
  return record;
});

/**
 * file.annotate (MOB-ATT-07; server change C20, CCWIS documents.document_annotation): marks, a label and a comment kept
 * beside a completed photo, which never changes. The annotation's id is the command's recordId.
 */
export interface StandInAnnotation {
  id: string;
  documentId: string;
  userId: string;
  shapes: unknown[];
  label: string | null;
  comment: string | null;
  version: number;
  updatedAt: string;
}

registerCommand('file.annotate', (ctx, env) => {
  const parsed = FileAnnotateBody.safeParse(env.payload);
  if (!parsed.success)
    throw new ValidationError(
      'The annotation is not valid.',
      parsed.error.issues.map((i) => ({ field: String(i.path[0] ?? 'shapes'), code: 'INVALID', message: i.message })),
    );
  const id = env.recordId;
  if (!id) throw new ValidationError('The annotation needs an id.', [{ field: 'recordId', code: 'REQUIRED', message: 'Required.' }]);
  const doc = ctx.state.documents[parsed.data.documentId];
  if (!doc || doc.userId !== ctx.user.id) throw new NotFoundError('Document not found.');
  if (env.caseRef && !findCase(ctx.state, env.caseRef.kind, env.caseRef.id)) throw new NotFoundError(RECORD_NOT_FOUND);
  if (!doc.complete)
    throw new ValidationError('The photo has not been uploaded yet.', [{ field: 'documentId', code: 'NOT_UPLOADED', message: 'Upload the photo first.' }]);
  if (!doc.contentType.startsWith('image/'))
    throw new ValidationError('Only photos can be annotated.', [{ field: 'documentId', code: 'NOT_A_PHOTO', message: 'Only photos can be annotated.' }]);
  const all = records(ctx.state, 'annotations') as Record<string, StandInAnnotation>;
  const existing = all[id];
  if (existing && existing.documentId !== doc.id) throw new ValidationError('This annotation belongs to another photo.');
  const row: StandInAnnotation = {
    id,
    documentId: doc.id,
    userId: ctx.user.id,
    shapes: parsed.data.shapes,
    label: parsed.data.label,
    comment: parsed.data.comment,
    version: existing ? existing.version + 1 : 0,
    updatedAt: new Date(ctx.now).toISOString(),
  };
  all[id] = row;
  return { id, version: row.version, documentId: doc.id };
});
