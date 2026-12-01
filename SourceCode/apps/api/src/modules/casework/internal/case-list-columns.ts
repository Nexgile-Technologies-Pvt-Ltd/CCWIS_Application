import { RESTRICTED_READ } from '../../../common/access-scope.js';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { IntakeReader } from '../../intake/intake.api.js';
import type { PersonDirectory } from '../../person/person.api.js';
import type { CaseCounty } from './case-county.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';
import { caseConfig, type ServiceCaseRow } from './casework.store.js';
import { type CaseListBatch, caseListBatch, childrenCounty } from './case-list-batch.js';

/**
 * Increment 157 (CJAMS My Service Case "ASSIGNMENT TYPE"): how the user is assigned to the case.
 * The family worker's assignment is to the whole family ("family"); the supervisor's is
 * "supervisor". CJAMS also shows "child" for a worker assigned to one child; the product assigns
 * workers to the case, not to a child (open question in the increment 157 brief).
 */
export function assignmentTypeOf(
  row: { readonly familyWorkerId: string | null; readonly supervisorId: string },
  userId: string,
): 'family' | 'supervisor' | null {
  if (row.familyWorkerId === userId) return 'family';
  if (row.supervisorId === userId) return 'supervisor';
  return null;
}

/**
 * Increment 157 (CJAMS My Service Case and supervisor ASSIGN CASE columns): per case, the sub
 * program area, the intake number, the intake's head of household, the end date, the jurisdiction
 * (the case's county, increment 75) and the user's assignment type. Increment 181: the county from
 * the batch read of the list (its source setting read once) and the CJAMS ASSIGN CASE placement
 * and service log status.
 */
export async function caseListColumns(
  tx: Tx,
  { intake, persons, counties }: { intake: IntakeReader; persons: PersonDirectory; counties: CaseCounty },
  rows: readonly ServiceCaseRow[],
  userId: string,
): Promise<{ columns: Map<string, Record<string, unknown>>; batch: CaseListBatch }> {
  const batch = await caseListBatch(
    tx,
    persons,
    rows.map((r) => r.id),
  );
  const source = await counties.source(tx);
  const intakes = await intake.listFacts(
    tx,
    rows.map((r) => r.reportId ?? ''),
  );
  const heads = await persons.summaries(tx, [
    ...new Set([...intakes.values()].map((f) => f.headOfHouseholdPersonId).filter((x) => x !== null)),
  ]);
  const out = new Map<string, Record<string, unknown>>();
  for (const r of rows) {
    const facts = r.reportId ? intakes.get(r.reportId) : undefined;
    const head = heads.find((h) => h.id === facts?.headOfHouseholdPersonId);
    out.set(r.id, {
      subProgramArea: r.subProgramArea,
      reportNumber: facts?.reportNumber ?? null,
      headOfHousehold: head ? [head.givenName, head.familyName].filter(Boolean).join(' ') : null,
      closedAt: r.closedAt?.toISOString() ?? null,
      jurisdiction:
        r.county && source === 'case'
          ? r.county
          : childrenCounty((batch.children.get(r.id) ?? []).map((id) => batch.people.get(id))),
      assignmentType: assignmentTypeOf(r, userId),
      placementStatus: batch.placement.get(r.id) ?? 'not-in-placement',
      serviceLogStatus: batch.serviceLogs.get(r.id) ?? 'none',
      // Increment 284 (ADP4-35, "My adoption cases"): start, planned end and the child's name.
      serviceStartOn: r.serviceStartOn,
      plannedEndOn: r.plannedEndOn,
      childName:
        (batch.children.get(r.id) ?? [])
          .map((id) => batch.people.get(id))
          .filter((p) => p !== undefined)
          .map((p) => [p.givenName, p.familyName].filter(Boolean).join(' '))
          .join(', ') || null,
    });
  }
  return { columns: out, batch };
}

/**
 * Increment 134 (F2-b), moved here at increment 157: cases from restricted reports only for the
 * people on them and holders of the restricted-read permission.
 */
export function withoutRestricted(
  all: readonly ServiceCaseRow[],
  restricted: ReadonlySet<string>,
  userId: string,
  caps: readonly string[],
): ServiceCaseRow[] {
  return all.filter(
    (r) =>
      !r.reportId ||
      !restricted.has(r.reportId) ||
      [r.familyWorkerId, r.supervisorId].includes(userId) ||
      caps.includes(RESTRICTED_READ),
  );
}

/**
 * Increment 246 (assign inbox TYPE column and the ASSIGN ADOPTION CASE tab): each case type's label
 * from `casework.case-config`, read once per type in the list. A type the configuration no longer
 * has keeps its key.
 */
export async function caseTypeLabels(
  tx: Tx,
  defs: DefinitionReader,
  rows: readonly ServiceCaseRow[],
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const type of new Set(rows.map((r) => r.caseType))) {
    const label = await caseConfig(tx, defs, type).then(
      (c) => c.caseLabel,
      () => '',
    );
    out.set(type, label || type);
  }
  return out;
}
