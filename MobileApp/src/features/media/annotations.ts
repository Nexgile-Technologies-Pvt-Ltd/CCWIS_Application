import { z } from 'zod';

/**
 * Photo annotation (MOB-ATT-07, BA1035; server change C20). Marks, a label and a comment are stored
 * beside the original photo, which never changes (evidence). The `file.annotate` payload is
 * `{ documentId, shapes, label, comment }` (API contract §8.2); the contract does not define
 * `shapes`, so this shape is the mobile team's proposal, to be agreed with the CCWIS server team.
 *
 * Coordinates are fractions of the photo's width and height (0 to 1), so marks stay in place at any
 * display size and on the web viewer.
 */
const Coord = z.number().min(0).max(1);
const Point = z.tuple([Coord, Coord]);

/** USWDS colours for marks (the theme's palette), so marks are legible on photos. */
export const MARK_COLOURS = ['#d83933', '#ffbe2e', '#00bde3', '#ffffff', '#1b1b1b'] as const;
const Colour = z.enum(MARK_COLOURS);
const Width = z.number().min(0.001).max(0.05);

export const Shape = z.discriminatedUnion('kind', [
  /** A free-hand line. */
  z.object({ kind: z.literal('path'), points: z.array(Point).min(2).max(2000), colour: Colour, width: Width }),
  /** An arrow pointing at something. */
  z.object({ kind: z.literal('arrow'), from: Point, to: Point, colour: Colour, width: Width }),
  /** A circle or oval around something. */
  z.object({ kind: z.literal('ellipse'), center: Point, rx: Coord, ry: Coord, colour: Colour, width: Width }),
]);
export type Shape = z.infer<typeof Shape>;

export const MAX_SHAPES = 100;
export const MAX_LABEL_LENGTH = 200;
export const MAX_COMMENT_LENGTH = 2000;

export const AnnotationInput = z.object({
  shapes: z.array(Shape).max(MAX_SHAPES),
  label: z.string().trim().max(MAX_LABEL_LENGTH).nullable(),
  comment: z.string().trim().max(MAX_COMMENT_LENGTH).nullable(),
});
export type AnnotationInput = z.infer<typeof AnnotationInput>;

/** The file.annotate payload (API contract §8.2). */
export const FileAnnotateBody = AnnotationInput.extend({ documentId: z.string().uuid() });
export type FileAnnotateBody = z.infer<typeof FileAnnotateBody>;

export interface AnnotationProblem {
  readonly field: 'shapes' | 'label' | 'comment';
  readonly code: 'INVALID' | 'TOO_LONG' | 'TOO_MANY' | 'REQUIRED';
  readonly message: string;
}

/** Checks an annotation; empty label and comment are stored as null. */
export function checkAnnotation(
  input: { shapes: unknown; label: string | null; comment: string | null },
): { ok: true; value: AnnotationInput } | { ok: false; problems: AnnotationProblem[] } {
  const label = input.label?.trim() ? input.label.trim() : null;
  const comment = input.comment?.trim() ? input.comment.trim() : null;
  const problems: AnnotationProblem[] = [];
  if (label && label.length > MAX_LABEL_LENGTH) problems.push({ field: 'label', code: 'TOO_LONG', message: `Use ${MAX_LABEL_LENGTH} characters or fewer.` });
  if (comment && comment.length > MAX_COMMENT_LENGTH)
    problems.push({ field: 'comment', code: 'TOO_LONG', message: `Use ${MAX_COMMENT_LENGTH} characters or fewer.` });
  const shapes = z.array(Shape).safeParse(input.shapes);
  if (!shapes.success) problems.push({ field: 'shapes', code: 'INVALID', message: 'A mark is not valid. Draw it again.' });
  else if (shapes.data.length > MAX_SHAPES) problems.push({ field: 'shapes', code: 'TOO_MANY', message: `Use ${MAX_SHAPES} marks or fewer.` });
  if (!problems.length && shapes.success && !shapes.data.length && !label && !comment)
    problems.push({ field: 'shapes', code: 'REQUIRED', message: 'Add a mark, a label or a comment.' });
  if (problems.length || !shapes.success) return { ok: false, problems };
  return { ok: true, value: { shapes: shapes.data, label, comment } };
}

/**
 * Turns a drawn stroke in display pixels into a path in photo fractions, dropping points closer
 * than `minStep` (a fraction) so a long stroke stays small.
 */
export function strokeToPath(
  points: readonly { x: number; y: number }[],
  box: { width: number; height: number },
  opts: { colour: (typeof MARK_COLOURS)[number]; width: number; minStep?: number },
): Shape | null {
  if (box.width <= 0 || box.height <= 0) return null;
  const step = opts.minStep ?? 0.004;
  const out: [number, number][] = [];
  for (const p of points) {
    const q: [number, number] = [clamp(p.x / box.width), clamp(p.y / box.height)];
    const last = out[out.length - 1];
    if (!last || Math.hypot(q[0] - last[0], q[1] - last[1]) >= step) out.push(q);
  }
  if (out.length > 2000) out.splice(2000);
  if (out.length < 2) return null;
  return { kind: 'path', points: out, colour: opts.colour, width: opts.width };
}

const clamp = (n: number) => Math.min(1, Math.max(0, Math.round(n * 10000) / 10000));
