import { z } from 'zod';
import { FormAnswers } from './form-answers';

/**
 * Exact copy of the service-case assessment request bodies (SourceCode/apps/api/src/modules/casework/
 * internal/case-assessments.controller.ts). schemas.test.ts compares the marked block with the server.
 */
// copy:service-bodies begin
const Answers = FormAnswers;
/** Increment 201 (A-18): case documents attached from the form's documents checklist. */
const DocumentIds = z.array(z.string().uuid()).max(50).optional();
const AssessmentBody = z.object({
  template: z.string().trim().min(1).max(64),
  childPersonId: z.string().uuid().optional(),
  answers: Answers,
  /** Increment 124. */
  draft: z.boolean().optional(),
  supervisorId: z.string().uuid().optional(),
  documentIds: DocumentIds,
});
const ReviseBody = z.object({
  answers: Answers,
  childPersonId: z.string().uuid().optional(),
  documentIds: DocumentIds,
});
const SendBody = z.object({ supervisorId: z.string().uuid().optional() });
// copy:service-bodies end

export const ServiceAssessmentBody = AssessmentBody;
export const ServiceReviseBody = ReviseBody;
export const ServiceSendBody = SendBody;
export type ServiceAssessmentBody = z.infer<typeof AssessmentBody>;
export type ServiceReviseBody = z.infer<typeof ReviseBody>;
