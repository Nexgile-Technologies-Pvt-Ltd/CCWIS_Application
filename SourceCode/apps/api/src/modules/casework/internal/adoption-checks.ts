import { adoption, caseContact, permanencyPlan } from '@ccwis/db';
import { and, eq, gte, isNull } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';
import type { CaseworkCheck, CaseworkCourtPort, CaseworkIcpcPort } from '../casework.api.js';
import { members } from './casework.store.js';
import { contactHasPurpose } from './contact.service.js';
import { activeRemovals, placements } from './removal.store.js';

export type AdoptionRow = typeof adoption.$inferSelect;
export const REQUIREMENTS_TABLE = 'casework.adoption-requirements';
const ENDED_RIGHTS = new Set(['terminated', 'relinquished', 'deceased-parent']);
const DAY = 86_400_000;

const check = (key: string, label: string, met: boolean, detail: string): CaseworkCheck => ({
  key,
  label,
  met,
  detail,
});

async function requirement(tx: Tx, defs: DefinitionReader, key: string): Promise<number> {
  return Number((await defs.decide(tx, REQUIREMENTS_TABLE, { requirement: key })).outputs[0]?.['value'] ?? 0);
}

/**
 * Increment 280 (decision Q12): whether the agency keeps one of the product's extra adoption steps
 * (the `step-*` rows of casework.adoption-requirements, 1 = on). A tenant provisioned before v3 has
 * no such row: the step stays on, as before.
 */
export async function stepOn(tx: Tx, defs: DefinitionReader, key: string): Promise<boolean> {
  const out = (await defs.decide(tx, REQUIREMENTS_TABLE, { requirement: key })).outputs[0]?.['value'];
  return out === undefined || out === null || Number(out) !== 0;
}

/** A step the agency turned off: met, and it says so. */
const off = (key: string, label: string) => check(key, label, true, 'Not required by the agency');

/** The child's current approved placement while in care, if any. */
export async function currentPlacement(tx: Tx, caseId: string, childPersonId: string) {
  const episodes = (await activeRemovals(tx, caseId)).filter((r) => r.childPersonId === childPersonId);
  const rows = await placements(
    tx,
    episodes.map((e) => e.id),
  );
  return rows.find((p) => p.status === 'approved') ?? null;
}

/** An approved permanency plan with adoption as its primary or concurrent goal (FD 07 §1). */
export async function hasAdoptionGoal(tx: Tx, caseId: string, childPersonId: string): Promise<boolean> {
  const rows = await tx.db
    .select({ primary: permanencyPlan.primaryGoal, concurrent: permanencyPlan.concurrentGoal })
    .from(permanencyPlan)
    .where(
      and(
        eq(permanencyPlan.caseId, caseId),
        eq(permanencyPlan.childPersonId, childPersonId),
        eq(permanencyPlan.status, 'approved'),
      ),
    );
  return rows.some((r) => r.primary === 'adoption' || r.concurrent === 'adoption');
}

/** Selecting the adoptive family (FD 07 §2): search, matching review, home study, selection. */
export async function matchChecks(
  tx: Tx,
  defs: DefinitionReader,
  row: AdoptionRow,
): Promise<CaseworkCheck[]> {
  const on: Record<string, boolean> = {
    'diligent-search': await stepOn(tx, defs, 'step-diligent-search'),
    'matching-review': await stepOn(tx, defs, 'step-matching-review'),
    'home-study': await stepOn(tx, defs, 'step-home-study'),
  };
  return [
    check(
      'diligent-search',
      'Diligent relative search completed',
      Boolean(row.diligentSearchOn),
      row.diligentSearchOn ?? 'Missing',
    ),
    check(
      'matching-review',
      'Matching review held',
      Boolean(row.matchingReviewOn),
      row.matchingReviewOn ?? 'Missing',
    ),
    check(
      'home-study',
      'Home study of the family approved',
      Boolean(row.homeStudyApprovedOn),
      row.homeStudyApprovedOn ?? 'Missing',
    ),
    check(
      'family-selected',
      'Adoptive family selected',
      Boolean(row.adoptiveProviderId && row.selectedOn),
      row.selectedOn ?? 'Missing',
    ),
  ].map((c) => (on[c.key] === false ? off(c.key, c.label) : c));
}

export async function placeChecks(
  tx: Tx,
  defs: DefinitionReader,
  row: AdoptionRow,
  icpc: CaseworkIcpcPort,
): Promise<CaseworkCheck[]> {
  const current = await currentPlacement(tx, row.caseId, row.childPersonId);
  const ok = Boolean(
    current && current.setting === 'pre-adoptive-home' && current.providerRefId === row.adoptiveProviderId,
  );
  return [
    check(
      'pre-adoptive-placement',
      'Placed in the selected family’s home as a pre-adoptive placement (approved)',
      ok,
      ok ? 'Placed' : 'Record and approve the placement on the Removal and placement tab',
    ),
    (await stepOn(tx, defs, 'step-icpc'))
      ? await icpcCheck(tx, row, icpc)
      : off('icpc-approved', "ICPC approval of the adoptive placement verified (another state's family)"),
  ];
}

/**
 * An adoptive placement in another state needs the receiving state's ICPC approval first (Minnesota
 * RFP FR8.94; increment 53). Adoptions within the state, or with no jurisdiction recorded, pass.
 */
async function icpcCheck(tx: Tx, row: AdoptionRow, icpc: CaseworkIcpcPort): Promise<CaseworkCheck> {
  const label = "ICPC approval of the adoptive placement verified (another state's family)";
  if (row.adoptionJurisdiction !== 'inter')
    return check('icpc-approved', label, true, 'Not an interstate adoption');
  const approved = await icpc.approvedAdoptivePlacement(tx, row.childPersonId);
  return check(
    'icpc-approved',
    label,
    Boolean(approved),
    approved
      ? `${approved.requestNumber} approved by ${approved.receivingState}${approved.decisionOn ? ` on ${approved.decisionOn}` : ''}`
      : 'Send an adoptive ICPC request on the Interstate (ICPC) tab and record the approval',
  );
}

/** Finalisation prerequisites (FD 07 §3, §6–8, §12, §15). */
export async function finaliseChecks(
  tx: Tx,
  defs: DefinitionReader,
  court: CaseworkCourtPort,
  row: AdoptionRow,
): Promise<CaseworkCheck[]> {
  const parents = (await members(tx, row.caseId))
    .filter((m) => m.roles.includes('parent'))
    .map((m) => m.personId);
  const rights = await court.parentalRightsForChild(tx, row.childPersonId);
  const free = parents.filter((p) =>
    rights.some((r) => r.parentPersonId === p && ENDED_RIGHTS.has(r.status) && !r.appealed),
  );
  const legallyFree = parents.length > 0 && free.length === parents.length;
  const placement = await currentPlacement(tx, row.caseId, row.childPersonId);
  const days = await requirement(tx, defs, 'supervision-days');
  const since = placement?.setting === 'pre-adoptive-home' ? placement.startAt : null;
  const daysIn = since ? Math.floor((tx.now.getTime() - since.getTime()) / DAY) : 0;
  const needVisits = await requirement(tx, defs, 'post-placement-visits');
  const visits = since
    ? (
        await tx.db
          .select({ people: caseContact.participantPersonIds })
          .from(caseContact)
          .where(
            and(
              eq(caseContact.caseId, row.caseId),
              contactHasPurpose('post-placement-visit'),
              gte(caseContact.occurredAt, since),
              isNull(caseContact.addendumOf),
            ),
          )
      ).filter((c) => c.people.includes(row.childPersonId)).length
    : 0;
  const decree = (await court.ordersForChild(tx, row.caseId, row.childPersonId)).find(
    (o) => o.type === 'adoption-decree',
  );
  return [
    check(
      'legally-free',
      'Child legally free (every parent’s rights ended, no appeal)',
      legallyFree,
      parents.length ? `${free.length} of ${parents.length} parents` : 'No parent on the case',
    ),
    check(
      'disclosure-approved',
      'Full disclosure to the family approved by the supervisor',
      row.disclosureStatus === 'approved',
      row.disclosureStatus === 'approved' ? 'Approved' : 'Not approved yet',
    ),
    (await stepOn(tx, defs, 'step-supervision-period'))
      ? check(
          'supervision-period',
          `At least ${days} days in the pre-adoptive home`,
          daysIn >= days,
          `${daysIn} days so far`,
        )
      : off('supervision-period', 'Supervision period in the pre-adoptive home'),
    (await stepOn(tx, defs, 'step-post-placement-visits'))
      ? check(
          'post-placement-visits',
          `At least ${needVisits} post-placement visits with the child`,
          visits >= needVisits,
          `${visits} recorded`,
        )
      : off('post-placement-visits', 'Post-placement visits with the child'),
    check(
      'decree-recorded',
      'Adoption decree recorded in Court',
      Boolean(decree),
      decree?.orderedOn ?? 'Missing',
    ),
  ];
}
