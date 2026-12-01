/**
 * Increment 236 (out-of-home spec part B, B12; gap Q-A12 "several plans per case, each with
 * versions"): pure facts about the service plans of a case. A version belongs to the plan named by
 * its `seriesId`; versions from before 236 have the case id there (one plan per case).
 */

export interface VersionFacts {
  readonly id: string;
  readonly caseId: string;
  readonly seriesId: string | null;
  readonly versionNo: number;
  readonly status: string;
  readonly name: string | null;
  readonly startOn: string | null;
  readonly endOn: string | null;
  readonly decidedAt: Date | null;
  readonly submittedAt: Date | null;
  readonly createdAt: Date;
}

export interface ItemFacts {
  readonly kind: string;
  readonly status: string | null;
}

/** The plan a version belongs to. */
export const seriesKey = (v: Pick<VersionFacts, 'seriesId' | 'caseId'>): string => v.seriesId ?? v.caseId;

/** The versions of one plan, newest first (the input is newest first, as `plans()` returns it). */
export function versionsOfSeries<T extends VersionFacts>(versions: readonly T[], series: string): T[] {
  return versions.filter((v) => seriesKey(v) === series);
}

/** Every plan's versions, the plan with the newest version first. */
export function groupSeries<T extends VersionFacts>(versions: readonly T[]): T[][] {
  const groups = new Map<string, T[]>();
  for (const v of versions) {
    const key = seriesKey(v);
    groups.set(key, [...(groups.get(key) ?? []), v]);
  }
  return [...groups.values()];
}

export interface PlanProgress {
  readonly total: number;
  readonly achieved: number;
  readonly notAchieved: number;
  readonly inProgress: number;
  /** Achieved goals out of all goals, rounded; 0 without goals (B12 "goal progress %"). */
  readonly percent: number;
}

/** B12 plan card: the goals by status. A goal without a status counts as in progress. */
export function planProgress(items: readonly ItemFacts[]): PlanProgress {
  const goals = items.filter((i) => i.kind === 'goal');
  const n = (s: string) => goals.filter((g) => (g.status ?? 'in-progress') === s).length;
  const achieved = n('achieved');
  return {
    total: goals.length,
    achieved,
    notAchieved: n('not-achieved'),
    inProgress: n('in-progress'),
    percent: goals.length ? Math.round((achieved / goals.length) * 100) : 0,
  };
}

/** A plan with a version the supervisor has or had (sent or decided) cannot be deleted. */
export function mayDeletePlan(versions: readonly Pick<VersionFacts, 'status' | 'submittedAt'>[]): boolean {
  return versions.every((v) => v.status === 'draft' && !v.submittedAt);
}

/**
 * Import Close Plan: a plan of the case is closed when its end date has passed and its latest
 * version is approved (B12 plan card). The goals, objectives and actions of its last approved
 * version are imported.
 */
export function isClosedPlan(
  versions: readonly Pick<VersionFacts, 'status' | 'endOn'>[],
  today: string,
): boolean {
  const latest = versions[0];
  // Demo validation video 3 (C-296, D-28): Close Plan ends the plan today, so a plan is closed
  // from the day its end date is reached.
  return Boolean(latest && latest.status === 'approved' && latest.endOn && latest.endOn <= today);
}

/**
 * Close Plan (video 3 f0112, next to Delete and Import): an approved plan that is still running
 * can be closed; it then ends today. A plan with an open draft or rejected version cannot be
 * closed until that version is deleted or approved.
 */
export function mayClosePlan(
  versions: readonly Pick<VersionFacts, 'status' | 'endOn'>[],
  today: string,
): boolean {
  const latest = versions[0];
  return Boolean(latest && latest.status === 'approved' && !isClosedPlan(versions, today));
}

/** The documents a version offers (casework.service-plan-documents output, comma separated). */
export function documentsOf(value: unknown): ('in-home' | 'out-of-home')[] {
  return String(value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s): s is 'in-home' | 'out-of-home' => s === 'in-home' || s === 'out-of-home');
}

/** What each plan audit action reads as in the plan's History (B12 plan card). */
export const PLAN_HISTORY_LABELS: Readonly<Record<string, string>> = {
  'casework.plan-version-started': 'Version created',
  'casework.plan-header-saved': 'Plan details saved',
  'casework.plan-item-added': 'Added',
  'casework.plan-item-updated': 'Changed',
  'casework.plan-item-removed': 'Removed',
  'casework.plan-candidacy-saved': 'Candidacy saved',
  'casework.candidacy-saved': 'Candidacy saved',
  'casework.plan-signature-added': 'Signature recorded',
  'casework.plan-submitted': 'Sent to the supervisor',
  'casework.plan-approved': 'Approved',
  'casework.plan-returned': 'Rejected',
  'casework.plan-version-deleted': 'Version deleted',
  'casework.plan-deleted': 'Plan deleted',
  'casework.plan-imported': 'Closed plan imported',
  'casework.plan-closed': 'Plan closed',
  'casework.plan-document-downloaded': 'Document printed',
};

export interface AuditEntry {
  readonly at: string;
  readonly action: string;
  readonly actorId: string;
  readonly detail: Record<string, unknown> | null;
}

/** The History of one plan: the case's audit entries about its versions, newest first. */
export function planHistory(
  entries: readonly AuditEntry[],
  versions: readonly Pick<VersionFacts, 'id' | 'versionNo'>[],
  names: Readonly<Record<string, string>>,
) {
  const versionNo = new Map(versions.map((v) => [v.id, v.versionNo]));
  return entries
    .filter((e) => {
      const planId = e.detail?.['planId'];
      return typeof planId === 'string' && versionNo.has(planId) && e.action in PLAN_HISTORY_LABELS;
    })
    .map((e) => {
      const kind = e.detail?.['kind'];
      const what = PLAN_HISTORY_LABELS[e.action] ?? e.action;
      return {
        at: e.at,
        action: e.action,
        label:
          typeof kind === 'string' && e.action.startsWith('casework.plan-item-') ? `${what}: ${kind}` : what,
        versionNo: versionNo.get(String(e.detail?.['planId'])) ?? null,
        by: names[e.actorId] ?? '',
        note: typeof e.detail?.['note'] === 'string' ? (e.detail['note'] as string) : null,
      };
    })
    .reverse();
}
