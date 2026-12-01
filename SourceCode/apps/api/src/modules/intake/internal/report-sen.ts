import { report, reportParticipant } from '@ccwis/db';
import type { FormResponse } from '@ccwis/engine-forms';
import { and, eq, inArray, isNull, lt, ne } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { PersonDirectory } from '../../person/person.api.js';
import { participantsOf, type ReportRow } from './report.store.js';

/** The screening tool fact an Active SEN child on the intake sets (cps-ir.sdm-derived source). */
export const ACTIVE_SEN_FACT = 'person.active-sen';

/**
 * Increment 173 (CJAMS SEN document, SDM; suite "Risk of Harm" r15, r72-73): the people on the
 * report who make the screening tool tick "Substance Exposed Newborn": flagged and Active, and not
 * already identified as SEN on another intake (one received before this one and worked on after the
 * flag was set). A Historic child does not count.
 */
export async function activeSenChildren(tx: Tx, persons: PersonDirectory, row: ReportRow): Promise<string[]> {
  const ids = (await participantsOf(tx, row.id)).map((p) => p.personId);
  const statuses = await persons.senStatus(tx, ids);
  const active = [...statuses.entries()].filter(([, s]) => s.status === 'active');
  if (!active.length) return [];
  const earlier = await tx.db
    .select({
      personId: reportParticipant.personId,
      submittedAt: report.submittedAt,
      updatedAt: report.updatedAt,
    })
    .from(reportParticipant)
    .innerJoin(report, eq(report.id, reportParticipant.reportId))
    .where(
      and(
        inArray(
          reportParticipant.personId,
          active.map(([id]) => id),
        ),
        ne(reportParticipant.reportId, row.id),
        lt(report.receivedAt, row.receivedAt),
        isNull(reportParticipant.deletedAt),
        isNull(report.deletedAt),
      ),
    );
  const day = (d: Date) => d.toISOString().slice(0, 10);
  return active
    .filter(
      ([id, s]) =>
        !earlier.some(
          (e) =>
            e.personId === id && s.flaggedOn !== null && day(e.submittedAt ?? e.updatedAt) >= s.flaggedOn,
        ),
    )
    .map(([id]) => id);
}

/** The answers with the SEN fact added when it holds (the outer `applicable` drops it again). */
export function withSenFact(answers: FormResponse, active: boolean): FormResponse {
  return active ? { ...answers, [ACTIVE_SEN_FACT]: true } : answers;
}
