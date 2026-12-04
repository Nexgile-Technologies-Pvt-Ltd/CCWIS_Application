import type { CaseKind } from '@/core/api/types';
import type { AttachmentKind } from '@/core/db/repos/attachments';

/**
 * Media rules copied from CCWIS (MOB-ATT-01..08, MOB-VIS-08). Pure TypeScript, so the device and the
 * tests share them. CCWIS decides at sync (Spec, tech §3.1 principle 4); these checks give the
 * worker fast feedback only.
 */

/**
 * Content types CCWIS accepts for upload, and its size limit.
 * Code: SourceCode/apps/api/src/modules/documents/documents.api.ts:94–101 (ALLOWED_CONTENT_TYPES,
 * MAX_UPLOAD_BYTES), checked again by the upload body in documents.controller.ts:26–35.
 */
export const CCWIS_CONTENT_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
] as const;
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

/** The refusal for a file over the limit (C7: the agency's mobile.settings upload-max-bytes). */
export function tooLargeMessage(limit: number): string {
  return `Files can be up to ${Math.floor(limit / (1024 * 1024))} MB.`;
}

/**
 * Video and audio the app records (server change C7): CCWIS accepts these from the app
 * (FIELD_MEDIA_TYPES in documents.api.ts) within the same 25 MB. The device captures them into the
 * vault and queues them like any file; CCWIS's answer decides, and a refusal keeps the file on the
 * device in Needs attention (Spec, tech §3.1 principles 4 and 5).
 */
export const VIDEO_CONTENT_TYPES = ['video/mp4', 'video/quicktime'] as const;
export const AUDIO_CONTENT_TYPES = ['audio/mp4'] as const;

/** Title: 1 to 200 characters after trimming (documents.controller.ts:29). */
export const MAX_TITLE_LENGTH = 200;
/** Category and code keys: ^[a-z][a-z0-9-]*$ (documents.controller.ts:27). */
export const CATEGORY_RE = /^[a-z][a-z0-9-]*$/;

/**
 * The record a document is filed on (Code: documents.api.ts:178–186 DOCUMENT_SUBJECTS). A contact
 * note's documents use investigation.contact (CPS) or casework.contact (service case), as on the web
 * (Project Documentation §9.3).
 */
export const DOCUMENT_SUBJECTS = {
  investigation: 'investigation.case',
  serviceCase: 'casework.service-case',
  person: 'person.person',
  investigationContact: 'investigation.contact',
  serviceCaseContact: 'casework.contact',
} as const;

export function contactSubjectType(kind: CaseKind): string {
  return kind === 'cps' ? DOCUMENT_SUBJECTS.investigationContact : DOCUMENT_SUBJECTS.serviceCaseContact;
}

export function caseSubjectType(kind: CaseKind): string {
  return kind === 'cps' ? DOCUMENT_SUBJECTS.investigation : DOCUMENT_SUBJECTS.serviceCase;
}

/**
 * Document categories CCWIS ships (code table `document-category`, Code:
 * SourceCode/packages/model/src/defaults/esign.ts:58–72). The agency's own table, when the server
 * sends it as reference data, replaces this list. `person-photo` is restricted to roles granted the
 * category (increment 214), so it is not offered for new files.
 */
export const DEFAULT_DOCUMENT_CATEGORIES: readonly { key: string; label: string }[] = [
  { key: 'case-records', label: 'Case records' },
  { key: 'signed-agreements', label: 'Signed agreements and plans' },
  { key: 'court', label: 'Court documents' },
  { key: 'medical', label: 'Medical records' },
  { key: 'education', label: 'Education records' },
  { key: 'person-photo', label: 'Person photos' },
  { key: 'purchase-invoices', label: 'Purchase Authorization/Invoice/Receipts' },
];
export const DOCUMENT_CATEGORY_TABLE = 'document-category';
/** The web's default category for a new file (apps/web/src/app/shared/document-upload-dialog.component.ts:186). */
export const DEFAULT_CATEGORY = 'case-records';

/** Photos, video and audio wait in low-bandwidth mode unless the worker sends them (MOB-ATT-08). */
export function isHeavyMedia(kind: AttachmentKind): boolean {
  return kind === 'photo' || kind === 'video' || kind === 'audio';
}

/** Image types the device converts to JPEG before storing (MOB-ATT-03: "for example HEIC to JPEG"). */
const CONVERTIBLE_IMAGE_TYPES = new Set(['image/heic', 'image/heif', 'image/heic-sequence', 'image/heif-sequence', 'image/webp', 'image/gif', 'image/bmp', 'image/tiff']);

export type ImagePlan = { action: 'keep' } | { action: 'to-jpeg'; reason: 'type' | 'size' };

/**
 * What to do with a photo before it goes to the vault (MOB-ATT-03): JPEG and PNG within the limit are
 * kept; HEIC, HEIF and other image types become JPEG; anything over the limit is re-encoded as JPEG.
 */
export function planImage(contentType: string, sizeBytes: number, limit = MAX_UPLOAD_BYTES): ImagePlan {
  const type = normaliseType(contentType);
  if (type === 'image/jpeg' || type === 'image/png') return sizeBytes <= limit ? { action: 'keep' } : { action: 'to-jpeg', reason: 'size' };
  return { action: 'to-jpeg', reason: 'type' };
}

export function isConvertibleImage(contentType: string): boolean {
  return CONVERTIBLE_IMAGE_TYPES.has(normaliseType(contentType));
}

export function normaliseType(contentType: string): string {
  const t = contentType.split(';')[0]!.trim().toLowerCase();
  if (t === 'image/jpg' || t === 'image/pjpeg') return 'image/jpeg';
  if (t === 'audio/m4a' || t === 'audio/x-m4a' || t === 'audio/aac') return 'audio/mp4';
  return t;
}

const BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  heic: 'image/heic',
  heif: 'image/heif',
  webp: 'image/webp',
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  m4a: 'audio/mp4',
};

/** The content type from a file name, when the platform gives none. */
export function typeFromName(fileName: string): string | null {
  const ext = fileName.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  return ext ? (BY_EXTENSION[ext] ?? null) : null;
}

/** The kind of attachment a content type makes, or null when the app does not take it. */
export function kindForType(contentType: string): AttachmentKind | null {
  const t = normaliseType(contentType);
  if (t === 'image/jpeg' || t === 'image/png' || isConvertibleImage(t)) return 'photo';
  if (t === 'application/pdf') return 'pdf';
  if (t === CCWIS_CONTENT_TYPES[3]) return 'file';
  if ((VIDEO_CONTENT_TYPES as readonly string[]).includes(t)) return 'video';
  if ((AUDIO_CONTENT_TYPES as readonly string[]).includes(t)) return 'audio';
  return null;
}

/** File picker filter: what a worker may attach from the device (MA11 b fallback). */
export const PICKER_TYPES: readonly string[] = [
  'image/*',
  'application/pdf',
  CCWIS_CONTENT_TYPES[3],
  ...VIDEO_CONTENT_TYPES,
  'audio/*',
];

export interface FieldProblem {
  readonly field: 'title' | 'category' | 'sizeBytes' | 'contentType';
  readonly code: 'REQUIRED' | 'TOO_LONG' | 'INVALID' | 'TOO_LARGE' | 'UNSUPPORTED_TYPE';
  readonly message: string;
}

/** Fast feedback before a file is queued; CCWIS checks again at sync. */
export function checkFileDetails(d: { title: string; category: string; sizeBytes: number; contentType: string }, limit = MAX_UPLOAD_BYTES): FieldProblem[] {
  const out: FieldProblem[] = [];
  const title = d.title.trim();
  if (!title) out.push({ field: 'title', code: 'REQUIRED', message: 'Enter a title.' });
  else if (title.length > MAX_TITLE_LENGTH) out.push({ field: 'title', code: 'TOO_LONG', message: `Use ${MAX_TITLE_LENGTH} characters or fewer.` });
  if (!CATEGORY_RE.test(d.category)) out.push({ field: 'category', code: 'INVALID', message: 'Choose a category.' });
  if (d.sizeBytes <= 0) out.push({ field: 'sizeBytes', code: 'INVALID', message: 'The file is empty.' });
  else if (d.sizeBytes > limit) out.push({ field: 'sizeBytes', code: 'TOO_LARGE', message: tooLargeMessage(limit) });
  if (!kindForType(d.contentType)) out.push({ field: 'contentType', code: 'UNSUPPORTED_TYPE', message: 'Attach a photo, PDF, Word document, video or audio file.' });
  return out;
}

/** A file name with only safe characters, the extension matching the stored type. */
export function safeFileName(base: string, contentType: string): string {
  const ext = extensionFor(contentType);
  const stem = base
    .replace(/\.[A-Za-z0-9]+$/, '')
    .replace(/[^A-Za-z0-9 _-]+/g, ' ')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 80);
  return `${stem || 'file'}${ext}`;
}

export function extensionFor(contentType: string): string {
  switch (normaliseType(contentType)) {
    case 'image/jpeg':
      return '.jpg';
    case 'image/png':
      return '.png';
    case 'application/pdf':
      return '.pdf';
    case CCWIS_CONTENT_TYPES[3]:
      return '.docx';
    case 'video/mp4':
      return '.mp4';
    case 'video/quicktime':
      return '.mov';
    case 'audio/mp4':
      return '.m4a';
    default:
      return '';
  }
}
