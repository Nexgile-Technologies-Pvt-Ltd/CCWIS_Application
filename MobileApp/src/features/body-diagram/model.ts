import type { CaseKind } from '@/core/api/types';
import type { ErrorDetail } from '@/core/shared';

/**
 * Child body diagram (functional specification §5; technical documentation §11; MOB-BODY-01..11).
 * A diagram is structured data, markers on a versioned outline, owned by one contact note and one
 * child. Photos and the rendered PDF are CCWIS documents linked to it (tech §11.2).
 */

/** Outline views (MOB-BODY-01): front and back are Must; left, right and head-and-face are Should. */
export type BodyView = 'front' | 'back' | 'left' | 'right' | 'head';
export const BODY_VIEWS: readonly BodyView[] = ['front', 'back', 'left', 'right', 'head'];

export const VIEW_LABELS: Readonly<Record<BodyView, string>> = {
  front: 'Front',
  back: 'Back',
  left: 'Left side',
  right: 'Right side',
  head: 'Head and face',
};

/** A marker stores its outline's id and version, so a redrawn outline never moves it (MOB-BODY-03, tech §11.1). */
export interface OutlineRef {
  readonly id: string;
  readonly version: number;
}

/**
 * One observed injury (functional specification §5.3; tech §11.2 body_marker; example tech §11.3).
 * Region and types are code keys from `injury-area` and `injury-characteristic` (MOB-BODY-04).
 */
export interface BodyMarker {
  readonly id: string;
  readonly outline: OutlineRef;
  readonly view: BodyView;
  /** Position as fractions of the outline, 0 to 1 (MOB-BODY-03). */
  readonly x: number;
  readonly y: number;
  readonly region: string | null;
  readonly types: readonly string[];
  readonly lengthCm: number | null;
  readonly widthCm: number | null;
  /** Text: whether colour and pattern become code tables is an open decision (functional spec §5.3). */
  readonly colour: string | null;
  readonly pattern: string | null;
  readonly count: number | null;
  /** What the worker saw (functional spec §5.1). */
  readonly description: string | null;
  /** The child's own words, verbatim, only if offered spontaneously (functional spec §5.3, §5.4). */
  readonly childStatement: string | null;
  readonly caregiverExplanation: string | null;
  /** Observed at: device clock; observed by: the signed-in user (functional spec §5.3). */
  readonly observedAt: string;
  readonly observedBy: string;
  /** CCWIS document ids of the marker's photos; on the device, the attachment ids (MOB-BODY-06). */
  readonly photoIds: readonly string[];
}

/**
 * Diagram on the device:
 * - draft: being recorded; editable while its note is editable (MOB-BODY-08)
 * - queued: body-diagram.save waits in the outbox; read-only
 * - synced: CCWIS holds it (version set)
 * - attention: CCWIS refused it; the worker fixes it and it is sent as a new command
 * - superseded: a later correction replaced it; kept read-only (MOB-BODY-08, tech §7)
 */
export type DiagramState = 'draft' | 'queued' | 'synced' | 'attention' | 'superseded';

export interface BodyDiagram {
  readonly id: string;
  readonly contactId: string;
  readonly caseKind: CaseKind;
  readonly caseId: string;
  readonly childPersonId: string;
  readonly state: DiagramState;
  /** "No visible injuries observed", recorded as an explicit finding (functional spec §5.1). */
  readonly noVisibleInjuries: boolean;
  /** CCWIS's version, once applied. */
  readonly version: number | null;
  /** The diagram this one corrects; null for the first. */
  readonly previousId: string | null;
  /** 1 for the first diagram, 2 for its first correction, and so on. */
  readonly revision: number;
  /** Age band of the outlines offered (D12 decides the bands). */
  readonly ageBand: string;
  readonly renderedAttachmentId: string | null;
  readonly commandId: string | null;
  readonly capturedAt: string;
  readonly updatedAt: string;
  readonly submittedAt: string | null;
  readonly syncedAt: string | null;
  readonly errors: readonly ErrorDetail[] | null;
  readonly markers: readonly BodyMarker[];
}

/**
 * Restricted document category for injury photos and the diagram PDF (MOB-BODY-06, MOB-BODY-10).
 * PROPOSED key: CCWIS has no such category yet; it is server change C7 (tech §10). Rename here only.
 */
export const INJURY_DOCUMENT_CATEGORY = 'injury-media';

/**
 * CCWIS names a category's permission `documents.category-<key>.access`
 * (SourceCode/apps/api/src/modules/authz/authz.api.ts:44).
 */
export const INJURY_CATEGORY_PERMISSION = `documents.category-${INJURY_DOCUMENT_CATEGORY}.access`;

/**
 * Index fields linking a document to its marker or diagram (tech §11.2: "an index field holding the
 * marker id"). PROPOSED names: CCWIS refuses index fields its `documents.index-fields` table does
 * not define, and keys must match ^[a-z][a-z0-9-]*$ (SourceCode/apps/api/src/modules/documents/
 * internal/index-fields.ts:53), so C7/C8 must add these two.
 */
export const INDEX_FIELD_MARKER = 'marker-id';
export const INDEX_FIELD_DIAGRAM = 'body-diagram-id';

/** Attachment owner types on the device (agreed with the media feature). */
export const OWNER_MARKER = 'body-marker';
export const OWNER_DIAGRAM = 'body-diagram';

/** The CCWIS document subject of a contact note (SourceCode/apps/api/src/modules/documents/documents.api.ts:175–176). */
export function contactSubjectType(kind: CaseKind): 'investigation.contact' | 'casework.contact' {
  return kind === 'cps' ? 'investigation.contact' : 'casework.contact';
}
