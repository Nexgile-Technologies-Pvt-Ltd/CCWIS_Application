import type { BodyMarker } from '../model';
import type { MarkView } from '../view-model';

/** Functional spec §5.1: "the app prompts for a scale reference in the frame". */
export const SCALE_PROMPT = 'Include a scale reference, such as a ruler, in the frame.';

/**
 * The camera screen for a mark's photo: the media feature's capture route with owner body-marker,
 * the restricted injury category (C7) and the scale prompt. The media feature saves the photo to the
 * vault and returns; the mark picks it up by owner (service.syncMarkerPhotos). Null until the media
 * feature's capture route is on this branch.
 */
export function markPhotoCameraHref(_v: MarkView, _m: BodyMarker): string | null {
  return null;
}
