import { z } from 'zod';

/**
 * Exact copy of the approval decision body (SourceCode/apps/api/src/modules/workflow/internal/
 * work.controller.ts). schemas.test.ts compares the marked block with the server source.
 */
// copy:decide-body begin
const DecideBody = z.object({
  decision: z.enum(['approve', 'return']),
  note: z.string().trim().max(2000).optional(),
});
// copy:decide-body end

export { DecideBody };
export type DecideInput = z.infer<typeof DecideBody>;
