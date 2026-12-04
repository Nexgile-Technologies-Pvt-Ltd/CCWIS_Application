import { z } from 'zod';
import type { ErrorDetail } from '@/core/shared';
import { BODY_VIEWS, type BodyDiagram, type BodyMarker } from './model';
import { getOutline } from './outlines';

/**
 * The body-diagram.save payload (API contract §8.2: "Diagram and markers (technical documentation
 * §11.2)"). Field names follow the example marker in tech §11.3; the rest of the shape is PROPOSED
 * here, to be agreed with the CCWIS server team (C8). The device and the stand-in CCWIS both use it.
 */

/** A code value matches ^[a-z][a-z0-9-]*$ (Project Documentation §9.1). */
const code = z.string().regex(/^[a-z][a-z0-9-]*$/);
const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
const isoTime = z.string().datetime({ offset: true });
/** Free text limits copied from allegation detail: list entries max(500), injury comment text(4000). */
const shortText = z.string().max(500).nullable();
const longText = z.string().max(4000).nullable();
const size = z.number().finite().positive().nullable();

export const MarkerBody = z.object({
  id: uuid,
  outline: z.object({ id: code, version: z.number().int().min(1) }),
  view: z.enum(BODY_VIEWS as [BodyMarker['view'], ...BodyMarker['view'][]]),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  region: code,
  types: z.array(code).min(1).max(100),
  lengthCm: size,
  widthCm: size,
  colour: shortText,
  pattern: shortText,
  count: z.number().int().min(1).nullable(),
  description: longText,
  childStatement: longText,
  caregiverExplanation: longText,
  observedAt: isoTime,
  observedBy: z.string().min(1).max(100),
  photoIds: z.array(uuid).max(100),
});
export type MarkerBody = z.infer<typeof MarkerBody>;

export const DiagramBody = z.object({
  id: uuid,
  contactId: uuid,
  childPersonId: uuid,
  previousId: uuid.nullable(),
  noVisibleInjuries: z.boolean(),
  capturedAt: isoTime,
  markers: z.array(MarkerBody),
});
export type DiagramBody = z.infer<typeof DiagramBody>;

/** Messages the worker sees beside the field (plain words, in the voice of CCWIS's own messages). */
export const BODY_MESSAGES = {
  region: 'Choose the body area.',
  types: 'Choose at least one injury type.',
  size: 'Enter a size in centimetres above 0.',
  count: 'Enter a whole number of 1 or more.',
  tooLong: (max: number) => `This is too long (${max.toLocaleString('en-US')} characters at most).`,
  empty: 'Mark each injury you see, or record "No visible injuries observed".',
  noneButMarked: 'Remove the marks, or clear "No visible injuries observed".',
  child: 'Choose a child who is on the case.',
  outline: 'This outline is not on this device. Update the app.',
  unknownCode: (v: string) => `Choose a current value; "${v}" is not one.`,
  summary: 'Finish the body diagram before you submit the note.',
} as const;

export interface DiagramValidationContext {
  /** People on the case; the server checks the child is on the case (tech §11.5). */
  memberIds: ReadonlySet<string>;
  /** Current `injury-area` and `injury-characteristic` keys (MOB-BODY-04); absent when not downloaded. */
  injuryAreas?: readonly string[];
  injuryCharacteristics?: readonly string[];
}

/** The payload a diagram sends. */
export function toDiagramBody(d: BodyDiagram): DiagramBody {
  return {
    id: d.id,
    contactId: d.contactId,
    childPersonId: d.childPersonId,
    previousId: d.previousId,
    noVisibleInjuries: d.noVisibleInjuries,
    capturedAt: d.capturedAt,
    markers: d.markers.map((m) => ({
      id: m.id,
      outline: { id: m.outline.id, version: m.outline.version },
      view: m.view,
      x: m.x,
      y: m.y,
      region: m.region ?? '',
      types: [...m.types],
      lengthCm: m.lengthCm,
      widthCm: m.widthCm,
      colour: blankToNull(m.colour),
      pattern: blankToNull(m.pattern),
      count: m.count,
      description: blankToNull(m.description),
      childStatement: blankToNull(m.childStatement),
      caregiverExplanation: blankToNull(m.caregiverExplanation),
      observedAt: m.observedAt,
      observedBy: m.observedBy,
      photoIds: [...m.photoIds],
    })),
  };
}

function blankToNull(v: string | null): string | null {
  return v === null || v.trim() === '' ? null : v;
}

/**
 * Checks a diagram before it is queued, on the device, and again on the stand-in CCWIS. Fields are
 * named `markers[<i>].<field>` so a screen can show each message beside its marker.
 */
export function validateDiagram(d: DiagramBody, ctx: DiagramValidationContext): ErrorDetail[] {
  const errors: ErrorDetail[] = [];
  if (!ctx.memberIds.has(d.childPersonId)) errors.push({ field: 'childPersonId', code: 'NOT_ON_CASE', message: BODY_MESSAGES.child });
  if (d.noVisibleInjuries && d.markers.length > 0)
    errors.push({ field: 'noVisibleInjuries', code: 'CONFLICTING', message: BODY_MESSAGES.noneButMarked });
  if (!d.noVisibleInjuries && d.markers.length === 0) errors.push({ field: 'markers', code: 'REQUIRED', message: BODY_MESSAGES.empty });

  const areas = ctx.injuryAreas ? new Set(ctx.injuryAreas) : null;
  const kinds = ctx.injuryCharacteristics ? new Set(ctx.injuryCharacteristics) : null;
  d.markers.forEach((m, i) => {
    const at = (f: string) => `markers[${i}].${f}`;
    const parsed = MarkerBody.safeParse(m);
    if (!parsed.success) {
      const seen = new Set<string>();
      for (const issue of parsed.error.issues) {
        const f = String(issue.path[0] ?? 'marker');
        if (seen.has(f)) continue;
        seen.add(f);
        errors.push({ field: at(f), code: issue.code === 'too_big' ? 'TOO_LONG' : 'INVALID', message: messageFor(f, issue) });
      }
    }
    if (!getOutline(m.outline)) errors.push({ field: at('outline'), code: 'UNKNOWN_OUTLINE', message: BODY_MESSAGES.outline });
    if (m.region && areas && !areas.has(m.region)) errors.push({ field: at('region'), code: 'UNKNOWN_CODE', message: BODY_MESSAGES.unknownCode(m.region) });
    for (const t of m.types)
      if (kinds && !kinds.has(t)) errors.push({ field: at('types'), code: 'UNKNOWN_CODE', message: BODY_MESSAGES.unknownCode(t) });
  });
  return errors;
}

function messageFor(field: string, issue: z.ZodIssue): string {
  switch (field) {
    case 'region':
      return BODY_MESSAGES.region;
    case 'types':
      return BODY_MESSAGES.types;
    case 'lengthCm':
    case 'widthCm':
      return BODY_MESSAGES.size;
    case 'count':
      return BODY_MESSAGES.count;
    default:
      if (issue.code === 'too_big' && typeof issue.maximum === 'number') return BODY_MESSAGES.tooLong(Number(issue.maximum));
      return issue.message;
  }
}
