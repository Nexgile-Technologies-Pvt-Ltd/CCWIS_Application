import { z } from 'zod';

/** Request bodies of the program-assignment routes (increment 88; moved here in increment 234). */
export const RECORD_TYPES = ['investigation.case', 'casework.service-case'] as const;
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const code = z.string().trim().min(1).max(64);
const recordType = z.enum(RECORD_TYPES);
export const AddBody = z.object({
  personId: z.string().uuid(),
  recordType,
  recordId: z.string().uuid(),
  programArea: code,
  subProgramArea: code.optional(),
  startOn: isoDate,
  /** Increment 143 (CJAMS Add Program Assignment "End Date"): optional planned end. */
  endOn: isoDate.optional(),
  ifpsAtRisk: z.boolean().optional(),
  /** Increment 234: the worker chose CONTINUE on the Program Assignment Alert (another one is open). */
  confirmOpen: z.boolean().optional(),
});
export type AddInput = z.infer<typeof AddBody>;
export const EndBody = z.object({ endOn: isoDate, endReason: code });
export const MoveBody = z.object({ programArea: code, subProgramArea: code.optional() });
export const ListQuery = z.object({ recordType, recordId: z.string().uuid() });
