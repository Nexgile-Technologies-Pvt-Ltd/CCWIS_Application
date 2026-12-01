import { ConcurrencyConflictError, NotFoundError } from '@ccwis/contracts';
import { allegation, quickPerson, report, reportParticipant } from '@ccwis/db';
import { and, asc, eq, gt, inArray, isNull, ne } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { FormResponses } from '../../forms/forms.api.js';
import type {
  PersonReport,
  AllegationView,
  IntakeSummary,
  LaterReport,
  RelatedReport,
  ParticipantView,
  ReportFacts,
} from '../intake.api.js';

export type ReportRow = typeof report.$inferSelect;

/** Persistence helpers for the report aggregate (no business rules here). */
export async function loadReport(tx: Tx, id: string): Promise<ReportRow> {
  const [row] = await tx.db
    .select()
    .from(report)
    .where(and(eq(report.id, id), isNull(report.deletedAt)));
  if (!row) throw new NotFoundError('Report not found');
  return row;
}

export async function saveReport(
  tx: Tx,
  current: ReportRow,
  changes: Partial<ReportRow>,
): Promise<ReportRow> {
  const [row] = await tx.db
    .update(report)
    .set({ ...changes, version: current.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
    .where(and(eq(report.id, current.id), eq(report.version, current.version)))
    .returning();
  if (!row) throw new ConcurrencyConflictError('Someone else changed this report. Reload it and try again.');
  return row;
}

export async function participantsOf(tx: Tx, reportId: string): Promise<ParticipantView[]> {
  return tx.db
    .select({
      id: reportParticipant.id,
      personId: reportParticipant.personId,
      roles: reportParticipant.roles,
      relationshipToVictim: reportParticipant.relationshipToVictim,
      headOfHousehold: reportParticipant.headOfHousehold,
      personRole: reportParticipant.personRole,
    })
    .from(reportParticipant)
    .where(and(eq(reportParticipant.reportId, reportId), isNull(reportParticipant.deletedAt)));
}

export async function allegationsOf(tx: Tx, reportId: string): Promise<AllegationView[]> {
  return tx.db
    .select({
      id: allegation.id,
      victimParticipantId: allegation.victimParticipantId,
      maltreatorParticipantId: allegation.maltreatorParticipantId,
      type: allegation.type,
      subtype: allegation.subtype,
      incidentDate: allegation.incidentDate,
      injuryDetails: allegation.injuryDetails,
      incidentLocation: allegation.incidentLocation,
      incidentAddress: allegation.incidentAddress,
    })
    .from(allegation)
    .where(and(eq(allegation.reportId, reportId), isNull(allegation.deletedAt)));
}

export async function reportFacts(tx: Tx, reportId: string): Promise<ReportFacts> {
  const row = await loadReport(tx, reportId);
  return {
    id: row.id,
    reportNumber: row.reportNumber,
    receivedAt: row.receivedAt,
    narrative: row.narrative,
    participants: await participantsOf(tx, reportId),
    allegations: await allegationsOf(tx, reportId),
    reporter: {
      name: row.reporterName,
      mandated: row.reporterMandated,
      anonymous: row.anonymous,
      unknown: row.reporterUnknown,
    },
  };
}

/** A multi-select answer as a list (a single stored value is one entry). */
const listAnswer = (answers: Record<string, unknown>, key: string): string[] => {
  const v = answers[key];
  return (Array.isArray(v) ? v : v === undefined || v === null || v === '' ? [] : [v]).map(String);
};

/**
 * Increment 103 (CJAMS case SUMMARY tab): the intake as a case shows it. Demo validation video 3
 * (C-190): with the report's details answers (`responses`), the request types and in-home
 * sub-types of a request for services.
 */
export async function reportSummary(
  tx: Tx,
  reportId: string,
  responses?: Pick<FormResponses, 'get'>,
): Promise<IntakeSummary> {
  const row = await loadReport(tx, reportId);
  const d = (row.reporterDetails ?? {}) as Record<string, unknown>;
  const text = (k: string) => (typeof d[k] === 'string' && d[k] ? (d[k] as string) : null);
  const answers =
    responses && row.detailsResponseId
      ? ((await responses.get(tx, row.detailsResponseId)).answers as Record<string, unknown>)
      : {};
  const address =
    ['line1', 'line2', 'city', 'state', 'postalCode'].map(text).filter(Boolean).join(', ') || null;
  const hidden = row.anonymous || row.reporterUnknown;
  const hoh = (await participantsOf(tx, reportId)).find((p) => p.headOfHousehold);
  // Increment 181 (video 1.234): the case Persons tab shows the intake's Quick Person History.
  const quick = await tx.db
    .select({
      id: quickPerson.id,
      givenName: quickPerson.givenName,
      familyName: quickPerson.familyName,
      roles: quickPerson.roles,
      resolvedPersonId: quickPerson.resolvedPersonId,
    })
    .from(quickPerson)
    .where(and(eq(quickPerson.reportId, reportId), isNull(quickPerson.deletedAt)))
    .orderBy(asc(quickPerson.createdAt));
  return {
    reportId: row.id,
    reportNumber: row.reportNumber,
    receivedAt: row.receivedAt.toISOString(),
    channel: row.channel,
    purpose: row.purpose,
    restricted: row.restricted,
    narrative: row.narrative,
    reporter: hidden
      ? null
      : {
          name: row.reporterName,
          role: row.reporterRole,
          organization: text('organization'),
          phone: text('phone'),
          email: text('email'),
          address,
          title: text('title'),
          phoneExt: text('phoneExt'),
        },
    createdAt: row.createdAt.toISOString(),
    incidentLocation: row.incidentLocation,
    headOfHouseholdPersonId: hoh?.personId ?? null,
    quickPersons: quick,
    requestTypes: listAnswer(answers, 'rfsTypes'),
    requestSubTypes: listAnswer(answers, 'inHomeSubtypes'),
  };
}

/** Increment 105 (CJAMS "Related cases"): other submitted reports naming any of the people, newest first. */
export async function relatedReports(
  tx: Tx,
  personIds: readonly string[],
  excludeReportId: string | null,
): Promise<RelatedReport[]> {
  if (!personIds.length) return [];
  const rows = await tx.db
    .selectDistinct({
      reportId: report.id,
      reportNumber: report.reportNumber,
      receivedAt: report.receivedAt,
      purpose: report.purpose,
      decision: report.decision,
      investigationId: report.investigationId,
      serviceCaseId: report.serviceCaseId,
    })
    .from(report)
    .innerJoin(reportParticipant, eq(reportParticipant.reportId, report.id))
    .where(
      and(
        inArray(reportParticipant.personId, [...personIds]),
        isNull(reportParticipant.deletedAt),
        isNull(report.deletedAt),
        ne(report.status, 'draft'),
      ),
    );
  return rows
    .filter((r) => r.reportId !== excludeReportId)
    .sort((a, b) => b.receivedAt.getTime() - a.receivedAt.getTime())
    .map((r) => ({ ...r, receivedAt: r.receivedAt.toISOString() }));
}

/** Submitted reports received after a date that name any of the given people (retention holds). */
export async function laterReportsInvolving(
  tx: Tx,
  personIds: readonly string[],
  after: Date,
): Promise<LaterReport[]> {
  if (personIds.length === 0) return [];
  return tx.db
    .selectDistinct({ id: report.id, reportNumber: report.reportNumber, receivedAt: report.receivedAt })
    .from(report)
    .innerJoin(reportParticipant, eq(reportParticipant.reportId, report.id))
    .where(
      and(
        inArray(reportParticipant.personId, [...personIds]),
        isNull(reportParticipant.deletedAt),
        isNull(report.deletedAt),
        gt(report.receivedAt, after),
        ne(report.status, 'draft'),
      ),
    )
    .orderBy(report.receivedAt);
}

/**
 * Increment 141: the reports naming a person (drafts too) and the investigation each opened, for
 * records keyed by the child (ICWA) before any service case exists.
 */
export async function reportsOfPerson(tx: Tx, personId: string): Promise<PersonReport[]> {
  return tx.db
    .selectDistinct({ reportId: report.id, investigationId: report.investigationId })
    .from(report)
    .innerJoin(reportParticipant, eq(reportParticipant.reportId, report.id))
    .where(
      and(
        eq(reportParticipant.personId, personId),
        isNull(reportParticipant.deletedAt),
        isNull(report.deletedAt),
      ),
    );
}
