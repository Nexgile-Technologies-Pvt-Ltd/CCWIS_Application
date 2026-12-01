import { ValidationError } from '@ccwis/contracts';
import { icwaDetermination, icwaInquiry } from '@ccwis/db';
import { desc, eq } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';

export const fieldError = (field: string, code: string, message: string) =>
  new ValidationError(message, [{ field, code, message }]);

export function determinations(tx: Tx, childId: string) {
  return tx.db
    .select()
    .from(icwaDetermination)
    .where(eq(icwaDetermination.childPersonId, childId))
    .orderBy(desc(icwaDetermination.versionNo));
}

/** Reason to know: a confirmed determination that ICWA applies, a provisional one, or an inquiry answer. */
export async function reasonToKnow(tx: Tx, childId: string): Promise<boolean> {
  const [latest] = await determinations(tx, childId);
  if (latest && latest.status === 'confirmed') return latest.applies;
  const answers = await tx.db
    .select({ response: icwaInquiry.response })
    .from(icwaInquiry)
    .where(eq(icwaInquiry.childPersonId, childId));
  return answers.some((a) => a.response === 'reason-to-know') || Boolean(latest?.applies);
}
