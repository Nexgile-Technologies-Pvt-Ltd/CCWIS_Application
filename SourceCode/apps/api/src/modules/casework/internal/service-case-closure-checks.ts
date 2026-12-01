import { safeCarePlan } from '@ccwis/db';
import { and, eq } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';
import type { CaseworkCheck } from '../casework.api.js';
import { closureChecksCjams } from './case-closure-extras.js';
import { caseConfig, members, plans, type ServiceCaseRow } from './casework.store.js';
import type { PersonDirectory } from '../../person/person.api.js';
import type { CourtLink } from './court-link.js';
import { activeRemovals } from './removal.store.js';

/**
 * What closing a service case needs (split from service-case.service.ts, increment 138): the
 * request-closure guards of the case's workflow, each with whether it is met.
 */
export async function closureChecksOf(
  tx: Tx,
  defs: DefinitionReader,
  court: CourtLink,
  row: ServiceCaseRow,
  persons?: Pick<PersonDirectory, 'relationshipsAmong'>,
): Promise<CaseworkCheck[]> {
  const definition = await defs.workflowAt(tx, row.workflowKey, row.workflowVersion);
  const guards = new Set(definition.transitions.find((t) => t.action === 'request-closure')?.guards);
  const versions = await plans(tx, row.id);
  const approved = versions.some((p) => p.status === 'approved');
  const pending = versions.some((p) => p.status === 'submitted');
  const inCare = await activeRemovals(tx, row.id);
  const needsPlan = (await caseConfig(tx, defs, row.caseType)).safeCarePlan;
  const approvedPlan = needsPlan
    ? (
        await tx.db
          .select({ id: safeCarePlan.id })
          .from(safeCarePlan)
          .where(and(eq(safeCarePlan.caseId, row.id), eq(safeCarePlan.status, 'approved')))
      ).length > 0
    : true;
  const all: CaseworkCheck[] = [
    {
      key: 'plan-approved',
      label: 'An approved service plan',
      met: approved,
      detail: approved ? 'Approved' : 'No approved version yet',
    },
    {
      key: 'no-plan-pending',
      label: 'No service plan version waiting for the supervisor',
      met: !pending,
      detail: pending ? 'A version is waiting' : 'None waiting',
    },
    {
      key: 'no-child-in-care',
      label: 'No child in out-of-home care (or waiting for removal approval)',
      met: inCare.length === 0,
      detail: inCare.length === 0 ? 'None' : `${inCare.length} removal(s) not ended`,
    },
    {
      key: 'safe-care-plan-approved',
      label: 'An approved Plan of Safe Care',
      met: approvedPlan,
      detail: needsPlan ? (approvedPlan ? 'Approved' : 'Not approved yet') : 'Not needed for this case type',
    },
    // Increment 175 (CJAMS Kinship suite r23): each child related to a parent or caregiver on the case.
    await relationshipsCheck(tx, row.id, persons),
    {
      key: 'closure-recorded',
      label: 'Closure record completed',
      met: Boolean(row.closureResponseId),
      detail: row.closureResponseId ? 'Recorded' : 'Missing',
    },
  ];
  // Increment 156: the product's checks beyond the CJAMS checklist are agency settings
  // (casework.closure-settings); a check switched off is met and marked "Not required".
  const switched: CaseworkCheck[] = [];
  for (const c of all)
    switched.push(
      (await closureSettingOn(tx, defs, c.key, row.caseType))
        ? c
        : { ...c, met: true, detail: CLOSURE_NOT_REQUIRED },
    );
  return [...switched, ...(await closureChecksCjams(tx, defs, row, court))].filter((c) => guards.has(c.key));
}

async function relationshipsCheck(
  tx: Tx,
  caseId: string,
  persons: Pick<PersonDirectory, 'relationshipsAmong'> | undefined,
): Promise<CaseworkCheck> {
  const people = await members(tx, caseId);
  const children = people.filter((m) => m.roles.includes('child')).map((m) => m.personId);
  const others = new Set(people.filter((m) => !m.roles.includes('child')).map((m) => m.personId));
  const links = persons
    ? await persons.relationshipsAmong(
        tx,
        people.map((m) => m.personId),
      )
    : [];
  const related = (id: string) =>
    links.some(
      (r) =>
        (r.personAId === id && others.has(r.personBId)) || (r.personBId === id && others.has(r.personAId)),
    );
  const missing = children.filter((c) => !related(c)).length;
  return {
    key: 'relationships-recorded',
    label: 'Every child is related to the alleged maltreator or caregiver on the Relationship tab',
    met: missing === 0,
    detail: missing ? `${missing} child(ren) without a relationship` : 'Recorded',
  };
}

/** The detail of a closure check the agency does not apply (increment 156); views leave it out. */
export const CLOSURE_NOT_REQUIRED = 'Not required';

/** Whether a closure check applies (casework.closure-settings; no row: it applies). */
export async function closureSettingOn(
  tx: Tx,
  defs: DefinitionReader,
  setting: string,
  caseType?: string,
): Promise<boolean> {
  // Increment 190: by case type (the three-item CJAMS checklist of the kinship and ROA OOS cases).
  const facts = { setting, caseType: caseType ?? null };
  return (await defs.decide(tx, 'casework.closure-settings', facts)).outputs[0]?.['value'] !== false;
}
