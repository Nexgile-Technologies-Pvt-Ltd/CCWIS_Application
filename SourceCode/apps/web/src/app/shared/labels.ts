import { inject, Injectable, signal } from '@angular/core';
import type { Tone } from '@ccwis/design/angular';
import { CcwisApi } from '../core/api/ccwis-api';

/** Business labels for statuses (from the workflow definitions) with a tone and icon each. */
export const STATUS: Record<string, { label: string; tone: Tone }> = {
  draft: { label: 'Draft', tone: 'neutral' },
  'pending-approval': { label: 'Waiting for screening', tone: 'info' },
  returned: { label: 'Returned', tone: 'warning' },
  'screened-in': { label: 'Screened in', tone: 'success' },
  'screened-out': { label: 'Screened out', tone: 'neutral' },
  assigned: { label: 'Assigned, not accepted', tone: 'warning' },
  open: { label: 'Open', tone: 'info' },
  'to-be-assigned': { label: 'To be assigned', tone: 'warning' },
  // Increment 156 (CJAMS): a service case reads "Open" while the supervisor reviews its closure.
  'closure-requested': { label: 'Open', tone: 'info' },
  closed: { label: 'Closed', tone: 'success' },
  'completion-requested': { label: 'Completion requested', tone: 'info' },
  completed: { label: 'Completed', tone: 'success' },
  appeal: { label: 'Under appeal', tone: 'warning' },
  'appeal-decided': { label: 'Appeal decided', tone: 'success' },
  expunged: { label: 'Expunged', tone: 'neutral' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
  submitted: { label: 'Waiting for supervisor', tone: 'info' },
  approved: { label: 'Approved', tone: 'success' },
  'in-care': { label: 'In care', tone: 'warning' },
  'exit-requested': { label: 'Exit from care requested', tone: 'info' },
  ended: { label: 'Ended', tone: 'success' },
};

export const statusOf = (key: string) => STATUS[key] ?? { label: key, tone: 'neutral' as Tone };

/** Code values by table, loaded once per session; `label(table, key)` falls back to the key. */
@Injectable({ providedIn: 'root' })
export class CodeLabels {
  private readonly api = inject(CcwisApi);
  readonly tables = signal<Record<string, { key: string; label: string }[]>>({});

  async load(...tables: string[]): Promise<void> {
    const loaded = await Promise.all(tables.map(async (t) => [t, await this.api.codes(t)] as const));
    this.tables.update((cur) => ({ ...cur, ...Object.fromEntries(loaded) }));
  }

  options(table: string): { key: string; label: string }[] {
    return this.tables()[table] ?? [];
  }

  label(table: string, key: string | null | undefined): string {
    if (!key) return '';
    return (
      this.options(table).find((v) => v.key === key)?.label ??
      this.retired()[table]?.find((v) => v.key === key)?.label ??
      key
    );
  }

  /** Increment 149: retired values keep their last label (a stored value the list no longer offers). */
  readonly retired = signal<Record<string, { key: string; label: string }[]>>({});
  async loadRetired(...tables: string[]): Promise<void> {
    const loaded = await Promise.all(
      tables.map(async (t) => [t, await this.api.retiredCodes(t).catch(() => [])] as const),
    );
    this.retired.update((cur) => ({ ...cur, ...Object.fromEntries(loaded) }));
  }
}

export function personName(p: { givenName: string; familyName: string } | null | undefined): string {
  return p ? `${p.givenName} ${p.familyName}` : 'Unknown person';
}

export function ageText(birthDate: string | null | undefined): string {
  const age = ageYears(birthDate);
  if (age === null) return 'age unknown';
  return age < 1 ? 'under 1' : `${age} yrs`;
}

/** Age in whole years today, or null when the date of birth is unknown. */
export function ageYears(birthDate: string | null | undefined): number | null {
  if (!birthDate) return null;
  const b = new Date(`${birthDate}T12:00:00`);
  const now = new Date(Date.now());
  let age = now.getFullYear() - b.getFullYear();
  if (now < new Date(now.getFullYear(), b.getMonth(), b.getDate())) age--;
  return age;
}

/** The code tables a form definition's fields use, so a page can load exactly those. */
export function formCodeTables(form: {
  sections: readonly {
    fields: readonly { codeTable?: string; columns?: readonly { codeTable?: string }[] }[];
  }[];
}): string[] {
  return [
    ...new Set(
      form.sections
        .flatMap((s) => s.fields)
        // Increment 181 (B:157): a grid's select columns name code tables too (MFIRA Primary Caregiver).
        .flatMap((f) => [f, ...(f.columns ?? [])])
        .map((f) => f.codeTable)
        .filter((t): t is string => Boolean(t)),
    ),
  ];
}

/** Increment 111 (CJAMS assign modal "Unit"): "SYN Case Worker · Caseworker · SYN CPS Team 1 · 4 open cases". */
export function workerText(w: {
  displayName: string;
  role?: string;
  unit?: string | null;
  caseload?: number;
}): string {
  return [w.displayName, w.role, w.unit].filter(Boolean).join(' · ') + caseloadText(w.caseload);
}

/** Increment 106 (CJAMS assign modal "case load"): " · 3 open cases" after a worker's name. */
export function caseloadText(n: number | undefined): string {
  return n === undefined ? '' : ` · ${n} open case${n === 1 ? '' : 's'}`;
}
