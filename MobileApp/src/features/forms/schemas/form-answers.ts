import { z } from 'zod';

/**
 * Exact copy of CCWIS's FormAnswers (SourceCode/apps/api/src/common/form-answers.ts): the answers to
 * a configured form. schemas.test.ts compares the marked block with the server source.
 */
// copy:form-answers begin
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
// copy:form-answers end
