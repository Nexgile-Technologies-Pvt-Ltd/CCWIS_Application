import { programAssignment } from '@ccwis/db';
import { and, eq, gt, isNull, or } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';

/** Increment 266: one person's program on one record, ended on a date with a reason. */
export interface EndForInput {
  readonly recordType: string;
  readonly recordId: string;
  readonly personId: string;
  readonly programArea: string;
  readonly endOn: string;
  readonly endReason: string;
}

/**
 * Increment 266 (GAP2-31, ADP4-12): the person's assignments in the program on the record still
 * open today (no end, or a planned end ahead), with the date each one ends on: the given date, or
 * its own start when it began after that date.
 */
export async function openToEnd(
  tx: Tx,
  input: EndForInput,
  today: string,
): Promise<{ id: string; endOn: string }[]> {
  const rows = await tx.db
    .select({ id: programAssignment.id, startOn: programAssignment.startOn })
    .from(programAssignment)
    .where(
      and(
        eq(programAssignment.recordType, input.recordType),
        eq(programAssignment.recordId, input.recordId),
        eq(programAssignment.personId, input.personId),
        eq(programAssignment.programArea, input.programArea),
        or(isNull(programAssignment.endOn), gt(programAssignment.endOn, today)),
        isNull(programAssignment.deletedAt),
      ),
    );
  return rows.map((r) => ({ id: r.id, endOn: r.startOn > input.endOn ? r.startOn : input.endOn }));
}
