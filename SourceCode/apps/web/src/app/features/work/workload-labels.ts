import type { DonutSlice, Tone } from '@ccwis/design/angular';
import type { WorkerLoad, WorkloadItemRow } from '../../core/api/ccwis-api';
import type { CodeLabels } from '../../shared/labels';

/** Increment 165: what each workload kind is called, and the code table naming its program or response. */
export const KIND_LABEL: Record<string, string> = {
  intake: 'Intake report',
  investigation: 'CPS case',
  'service-case': 'Service case',
  placement: 'Child in out-of-home care',
};
const SUB_TABLE: Record<string, string> = {
  intake: 'intake-purpose',
  'service-case': 'program-area',
  placement: 'placement-setting',
};
/** The CPS response pathways (CJAMS CPS-IR, CPS-AR, CPS-ROH). */
const PATHWAY: Record<string, string> = { ir: 'IR', ar: 'AR', roh: 'ROH' };
export const WORKLOAD_CODE_TABLES = Object.values(SUB_TABLE);

export function subKindLabel(codes: CodeLabels, kind: string, subKind: string | null): string {
  if (!subKind) return '—';
  if (kind === 'investigation') return PATHWAY[subKind] ?? subKind.toUpperCase();
  const table = SUB_TABLE[kind];
  return table ? codes.label(table, subKind) : subKind;
}

/** "2 (IR 1, AR 1)": a count with its breakdown by program or response. */
export function countWithBreakdown(codes: CodeLabels, w: WorkerLoad, kind: string): string {
  const n = w.counts[kind] ?? 0;
  const parts = Object.entries(w.bySubKind[kind] ?? {}).map(
    ([sub, count]) => `${subKindLabel(codes, kind, sub === 'unknown' ? null : sub)} ${count}`,
  );
  return n && parts.length ? `${n} (${parts.join(', ')})` : String(n);
}

/** "Over standard (113%)": the status in words, never colour alone. */
export const standardText = (w: WorkerLoad): string =>
  w.percentOfStandard === null ? w.statusLabel : `${w.statusLabel} (${w.percentOfStandard}%)`;

/** "4.5 of 4", or the score alone without a standard. */
export const scoreText = (w: WorkerLoad): string =>
  w.standard === null ? String(w.score) : `${w.score} of ${w.standard}`;

/** Increment 257: the caseload status pill's tone (the words say it; the tone only reinforces it). */
export const standardPill = (w: Pick<WorkerLoad, 'status'>): Tone =>
  w.status === 'over' ? 'warning' : w.status === 'within' ? 'success' : 'neutral';

/** Increment 257: what each kind is called on the team donut (the grid's column names). */
const TEAM_KIND: readonly [string, string, Tone][] = [
  ['intake', 'Intake reports', 'info'],
  ['investigation', 'CPS cases', 'warning'],
  ['service-case', 'Service cases', 'success'],
  ['placement', 'Children in out-of-home care', 'neutral'],
];

/** Increment 257: the team's open items by type (the members' counts summed); none left out. */
export function teamSlices(workers: readonly Pick<WorkerLoad, 'counts'>[]): DonutSlice[] {
  return TEAM_KIND.map(([key, label, tone]) => ({
    key,
    label,
    tone,
    count: workers.reduce((n, w) => n + (w.counts[key] ?? 0), 0),
  })).filter((s) => s.count);
}

/** Increment 257: one member's open items by type, for the worker view's donut. */
export function itemSlices(items: readonly Pick<WorkloadItemRow, 'kind'>[]): DonutSlice[] {
  return TEAM_KIND.map(([key, , tone]) => ({
    key,
    label: KIND_LABEL[key] ?? key,
    tone,
    count: items.filter((i) => i.kind === key).length,
  })).filter((s) => s.count);
}

/** Mockups 2026-11-06 (My Team): a member's active cases, their CPS and service cases. */
export const activeCases = (w: Pick<WorkerLoad, 'counts'>): number =>
  (w.counts['investigation'] ?? 0) + (w.counts['service-case'] ?? 0);

/**
 * Mockups 2026-11-06 (My Team): the caseload bar, the share of the agency's standard the member
 * carries (capped at 100% wide) in the status's tone, with the words beside it; null without a
 * standard (the words alone).
 */
export function standardBar(
  w: Pick<WorkerLoad, 'status' | 'percentOfStandard'>,
): { readonly width: number; readonly tone: Tone } | null {
  if (w.percentOfStandard === null) return null;
  return { width: Math.min(100, Math.max(0, w.percentOfStandard)), tone: standardPill(w) };
}
