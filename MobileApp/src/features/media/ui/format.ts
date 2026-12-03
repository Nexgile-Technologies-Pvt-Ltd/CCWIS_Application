import type { CaseKind } from '@/core/api/types';
import type { AttachmentKind } from '@/core/db/repos/attachments';
import type { MediaTarget } from '@/features/routes';
import type { IconName } from '@/ui/components/Icon';
import type { AttachmentStatus } from '../api';
import type { MediaFile } from '../repo';
import { checkFileDetails, type FieldProblem } from '../rules';

/**
 * Display helpers and route parameters for the media screens. Plain TypeScript (no React Native),
 * so the Node tests cover them.
 */

export type StatusTone = 'neutral' | 'info' | 'success' | 'warning' | 'error';

const KIND_LABEL: Record<AttachmentKind, string> = {
  photo: 'Photo',
  video: 'Video',
  audio: 'Audio recording',
  scan: 'Scanned paper',
  pdf: 'PDF',
  file: 'Document',
};

const KIND_ICON: Record<AttachmentKind, IconName> = {
  photo: 'image-outline',
  video: 'video-outline',
  audio: 'microphone-outline',
  scan: 'file-document-outline',
  pdf: 'file-pdf-box',
  file: 'file-word-outline',
};

export const kindLabel = (k: AttachmentKind) => KIND_LABEL[k];
export const kindIcon = (k: AttachmentKind) => KIND_ICON[k];

const STATUS_TONE: Record<AttachmentStatus['key'], StatusTone> = {
  'on-device': 'neutral',
  waiting: 'info',
  held: 'warning',
  sending: 'info',
  'in-ccwis': 'success',
  attention: 'error',
};

/** Short badge text; the full sentence is the status label. */
const STATUS_SHORT: Record<AttachmentStatus['key'], string> = {
  'on-device': 'On this device',
  waiting: 'Waiting to send',
  held: 'Held',
  sending: 'Sending',
  'in-ccwis': 'In CCWIS',
  attention: 'Needs attention',
};

export const statusTone = (s: AttachmentStatus) => STATUS_TONE[s.key];
export const statusShort = (s: AttachmentStatus) => STATUS_SHORT[s.key];

/** Where the photo's marks, label and comment are (MOB-ATT-07; sent once CCWIS holds the photo, C20). */
export function annotationStatus(mf: MediaFile | null): { short: string; label: string; tone: StatusTone } | null {
  switch (mf?.annotationState ?? 'none') {
    case 'none':
      return null;
    case 'pending':
      return { short: 'On this device', label: 'Saved on this device. The marks send once the photo is in CCWIS.', tone: 'neutral' };
    case 'queued':
      return { short: 'Waiting to send', label: 'Saved on this device. The marks send when CCWIS is reachable.', tone: 'info' };
    case 'synced':
      return { short: 'In CCWIS', label: 'The marks are in CCWIS.', tone: 'success' };
    default:
      return { short: 'Needs attention', label: mf?.annotationError?.message ?? 'CCWIS did not accept the marks. Edit them and save again.', tone: 'error' };
  }
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  const mb = bytes / (1024 * 1024);
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

/** "1:05" or "1:02:03". */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

// ----- route parameters --------------------------------------------------------------------------------

export type RawParams = Record<string, string | string[] | undefined>;

const one = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);
const OWNER_TYPE_RE = /^[a-z][a-z0-9-]{0,39}$/;

/** The owner a list or capture screen works on, from routes.media / routes.mediaCamera. Null when incomplete. */
export function parseTarget(p: RawParams): MediaTarget | null {
  const kind = one(p.kind);
  const caseId = one(p.caseId);
  const ownerType = one(p.ownerType);
  const ownerId = one(p.ownerId);
  if (kind !== 'cps' && kind !== 'service') return null;
  if (!caseId || !ownerId || !ownerType || !OWNER_TYPE_RE.test(ownerType)) return null;
  const label = one(p.label)?.trim();
  return { kind: kind as CaseKind, caseId, ownerType, ownerId, ...(label ? { label } : {}) };
}

export interface CaptureParams {
  target: MediaTarget;
  mode: 'photo' | 'video';
  /** A category the linking feature fixed (for example the body diagram's 'injury-media'). */
  category: string | null;
  title: string;
  prompt: string | null;
}

export function parseCapture(p: RawParams): CaptureParams | null {
  const target = parseTarget(p);
  if (!target) return null;
  const mode = one(p.mode) === 'video' ? 'video' : 'photo';
  return {
    target,
    mode,
    category: one(p.category)?.trim() || null,
    title: one(p.title)?.trim() ?? '',
    prompt: one(p.prompt)?.trim() || null,
  };
}

/** The CaptureTarget the device adapters take. */
export function captureTarget(t: MediaTarget, d: { category: string; title: string }) {
  return { caseRef: { kind: t.kind, id: t.caseId }, owner: { type: t.ownerType, id: t.ownerId }, category: d.category, title: d.title };
}

const OWNER_LABEL: Record<string, string> = {
  contact: 'Contact note',
  case: 'Case',
  person: 'Person',
  'body-marker': 'Body diagram mark',
  'body-diagram': 'Body diagram',
};

/** What a file belongs to, for its detail screen. */
export const ownerLabel = (ownerType: string) => OWNER_LABEL[ownerType] ?? 'Record';

/** Error codes from the media services, as the worker reads them. */
export function actionError(e: unknown): string {
  const code = e instanceof Error ? e.message : '';
  switch (code) {
    case 'ATTACHMENT_READ_ONLY':
    case 'ATTACHMENT_IN_CCWIS':
      return 'This file is already in CCWIS or sending, so it can no longer be changed here.';
    case 'NOTHING_TO_RETRY':
      return 'This file no longer needs attention.';
    case 'OWNER_NOT_ON_DEVICE':
      return 'The record this file belongs to is no longer on this device.';
    case 'ATTACHMENT_NOT_FOUND':
      return 'This file is no longer on this device.';
    case 'LOCKED':
      return 'Unlock the app and try again.';
    default:
      return 'That did not work. Try again.';
  }
}

/**
 * The title and category checks, run before a capture is handed to its adapter: the adapters delete
 * the camera's or recorder's cache file once called, so a missing title must be caught first.
 */
export function detailsProblems(title: string, category: string | null): FieldProblem[] {
  return checkFileDetails({ title, category: category ?? '', sizeBytes: 1, contentType: 'application/pdf' }).filter(
    (p) => p.field === 'title' || p.field === 'category',
  );
}

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** The kind of a CCWIS document, from its content type, for the Documents list. */
export function documentTypeLabel(contentType: string): string {
  const t = contentType.split(';')[0]!.trim().toLowerCase();
  if (t === 'application/pdf') return 'PDF';
  if (t.startsWith('image/')) return 'Photo';
  if (t === DOCX || t === 'application/msword') return 'Word document';
  return 'File';
}

/** How the app's own viewer shows a kept document: PDF pages, an image, or details only (Word). */
export function documentViewer(contentType: string): 'pdf' | 'image' | 'none' {
  const t = contentType.split(';')[0]!.trim().toLowerCase();
  if (t === 'application/pdf') return 'pdf';
  if (t === 'image/jpeg' || t === 'image/png' || t === 'image/heic' || t === 'image/heif' || t === 'image/webp') return 'image';
  return 'none';
}
