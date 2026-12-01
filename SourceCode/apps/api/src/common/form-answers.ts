import type { FormDefinition, FormResponse } from '@ccwis/engine-forms';
import { z } from 'zod';

/**
 * The answers to a configured form: scalars, option lists and (increment 146) grid rows — the
 * SAFE-C safety plan and its signers. The form engine validates the shape against the definition.
 */
export const FormAnswers = z.record(
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(z.string()),
    // Increment 203: a per-person entry can hold a rating (a number).
    z.array(z.record(z.union([z.string(), z.number(), z.boolean(), z.null()]))).max(100),
  ]),
);

/**
 * Increment 147: a client that names one child (`childPersonId`, from before the SAFE-C child grid)
 * gets that child as the grid's one row when it sent no grid; answers with a grid are kept as sent.
 */
export function withChildRow(
  definition: FormDefinition,
  answers: FormResponse,
  childPersonId: string | undefined,
): FormResponse {
  if (!childPersonId) return answers;
  for (const field of definition.sections.flatMap((s) => s.fields)) {
    const column = field.type === 'grid' ? field.columns?.find((c) => c.subject) : undefined;
    const given = answers[field.key];
    if (column && (given === undefined || given === null || (Array.isArray(given) && given.length === 0)))
      return { ...answers, [field.key]: [{ [column.key]: childPersonId }] };
  }
  return answers;
}

/**
 * Increment 147 (CPS) and 201 (both cases): the supervisor's review recorded on an assessment —
 * Assessment Status, comments, a drawn signature (PNG data URL) and the reviewed date.
 */
export const AssessmentReviewBody = z.object({
  status: z.enum(['accepted', 'rejected']).optional(),
  comments: z.string().trim().max(4000).optional(),
  signature: z
    .string()
    .max(200_000)
    .regex(/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/)
    .optional(),
  reviewedOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});
