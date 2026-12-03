import { routes } from '@/features/routes';
import { INJURY_DOCUMENT_CATEGORY, OWNER_MARKER, type BodyMarker } from '../model';
import type { MarkView } from '../view-model';

/** Functional spec §5.1: "the app prompts for a scale reference in the frame". */
export const SCALE_PROMPT = 'Include a scale reference, such as a ruler, in the frame.';

/**
 * The camera screen for a mark's photo: the media feature's capture route with owner body-marker,
 * the restricted injury category (C7) and the scale prompt. The media feature saves the photo to the
 * vault and returns; the mark picks it up by owner (service.syncMarkerPhotos) and the diagram queues
 * it after body-diagram.save.
 */
export function markPhotoCameraHref(v: MarkView, m: BodyMarker): string | null {
  const d = v.diagram.diagram;
  return routes.mediaCamera({
    kind: d.caseKind,
    caseId: d.caseId,
    ownerType: OWNER_MARKER,
    ownerId: m.id,
    mode: 'photo',
    category: INJURY_DOCUMENT_CATEGORY,
    title: `Body diagram, mark ${v.index + 1}, photo ${v.photos.length + 1}`,
    prompt: SCALE_PROMPT,
  });
}
