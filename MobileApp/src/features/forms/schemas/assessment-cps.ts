import { z } from 'zod';
import { FormAnswers } from './form-answers';

/**
 * Exact copy of the CPS assessment request bodies (SourceCode/apps/api/src/modules/investigation/
 * internal/cps-assessments.controller.ts). The `assessment.save` and `assessment.submit` payloads are
 * these bodies (API contract §8.2), so CCWIS validates them in one place. schemas.test.ts compares
 * the marked block with the server source.
 */
// copy:cps-bodies begin
const code = z.string().regex(/^[a-z][a-z0-9-]*$/);
/** Increment 201 (A-18): case documents attached from the form's documents checklist. */
const DocumentIds = z.array(z.string().uuid()).max(50).optional();
const AssessmentBody = z.object({
  type: code,
  childPersonId: z.string().uuid().optional(),
  answers: FormAnswers,
  /** Increment 147. */
  draft: z.boolean().optional(),
  supervisorId: z.string().uuid().optional(),
  documentIds: DocumentIds,
});
const ReviseBody = z.object({ answers: FormAnswers, documentIds: DocumentIds });
const SendBody = z.object({ supervisorId: z.string().uuid().optional() });
// copy:cps-bodies end

export const CpsAssessmentBody = AssessmentBody;
export const CpsReviseBody = ReviseBody;
export const CpsSendBody = SendBody;
export type CpsAssessmentBody = z.infer<typeof AssessmentBody>;
export type CpsReviseBody = z.infer<typeof ReviseBody>;
