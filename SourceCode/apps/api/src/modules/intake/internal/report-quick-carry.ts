import { quickPerson } from '@ccwis/db';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { OpenServiceCase, ServiceCasePort } from '../intake.api.js';

/**
 * Increment 190 (ROH-27; CJAMS Risk of Harm document, Note under image7: "You can also add
 * demographic details to a quick card person for confirmation. Quick card persons can be removed
 * with supervisor approval if they are incorrect"): the report's quick person cards never searched
 * and added at intake go to the service case it opens, where the worker completes or removes them.
 */
export async function openQuickPersons(tx: Tx, reportId: string): Promise<OpenServiceCase['quickPersons']> {
  const cards = await tx.db
    .select()
    .from(quickPerson)
    .where(
      and(
        eq(quickPerson.reportId, reportId),
        isNull(quickPerson.deletedAt),
        isNull(quickPerson.resolvedPersonId),
      ),
    )
    .orderBy(asc(quickPerson.createdAt));
  return cards.map((c) => ({
    quickPersonId: c.id,
    givenName: c.givenName,
    familyName: c.familyName,
    birthDate: c.birthDate,
    age: c.age,
    sex: c.sex,
    roles: c.roles,
  }));
}

/** The casework port, with the report's open quick person cards added to every case it opens. */
export function withQuickPersons(port: ServiceCasePort): ServiceCasePort {
  return {
    open: async (tx, input) =>
      port.open(tx, {
        ...input,
        quickPersons: input.quickPersons ?? (await openQuickPersons(tx, input.reportId)),
      }),
    cancel: (tx, id, reason) => port.cancel(tx, id, reason),
  };
}
