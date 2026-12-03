import { BodyDiagramAccessError } from '../access';
import { BodyDiagramError } from '../service';

/** What the worker reads when an action cannot be done (plain words, no codes). */
const MESSAGES: Record<BodyDiagramError['code'], string> = {
  NOT_FOUND: 'This diagram is not on this device.',
  NOTE_NOT_FOUND: 'The visit note is not on this device.',
  NOTE_READ_ONLY: 'The note has been submitted, so a new diagram cannot be started on it.',
  READ_ONLY: 'This diagram has been sent. To change it, choose Correct this diagram.',
  NOT_ON_CASE: 'Choose a child who is on the case.',
  NO_VISIBLE_INJURIES_SET: 'Clear "No visible injuries observed" before you add a mark.',
  HAS_MARKERS: 'Remove the marks before you record "No visible injuries observed".',
  HAS_PHOTOS: 'Delete the photos of this mark first.',
  PHOTO_NOT_AVAILABLE: 'This photo cannot be linked to the mark.',
  PHOTO_OWNED: 'This photo was taken for the mark. To remove it, open the photo and delete it.',
  SUBMIT_WITH_NOTE: 'This diagram is sent with the visit note when you submit the note.',
  NOT_SUBMITTED: 'Only a diagram that has been sent can be corrected.',
  ALREADY_CORRECTED: 'A later version of this diagram already exists.',
  NOT_RENDERABLE: 'The summary is made after the diagram is sent.',
};

export function errorText(e: unknown): string {
  if (e instanceof BodyDiagramError) return MESSAGES[e.code];
  if (e instanceof BodyDiagramAccessError) return e.message;
  return 'Something went wrong on this device. Your work is saved. Try again.';
}
