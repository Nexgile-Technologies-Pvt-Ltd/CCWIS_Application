import { z } from 'zod';

/**
 * Exact copy of the e-signature request bodies (SourceCode/apps/api/src/modules/esign/internal/
 * esign.controller.ts). The `esign.sign` payload is SignBody (API contract §8.2, MOB-SIG-01).
 * schemas.test.ts compares the marked block with the server source.
 */
// copy:esign-bodies begin
const code = z.string().regex(/^[a-z][a-z0-9-]*$/);
const EnvelopeBody = z.object({
  documentId: z.string().uuid(),
  childPersonId: z.string().uuid(),
  title: z.string().trim().min(3).max(200),
  signers: z
    .array(
      z.object({
        role: code,
        name: z.string().trim().min(2).max(200),
        personId: z.string().uuid().optional(),
        delivery: code,
      }),
    )
    .min(1)
    .max(10),
});
const SignBody = z.object({
  method: z.enum(['typed', 'drawn']),
  typedName: z.string().trim().min(2).max(200),
  drawnImage: z.string().max(200_000).optional(),
  identityCheck: code,
  attested: z.boolean(),
});
// copy:esign-bodies end

export { EnvelopeBody, SignBody };
export type SignInput = z.infer<typeof SignBody>;
