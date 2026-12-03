import type { ConflictRule, ConflictRuleAction } from '../api/types';
import type { FieldConflict } from '../db/repos/conflicts';

/**
 * Field-by-field comparison after a 409 on a change to a synced record (Spec, tech §7; MOB-SYNC-05):
 * fields changed only on the device are re-applied on the new version; a field changed on both sides
 * is settled by the agency's rule (mobile.conflict-rules, C17): CCWIS wins, the worker chooses (the
 * default for contact-note fields), or an administrator is alerted. Nothing is silently discarded:
 * the device value is kept in the conflict record either way.
 */
export const CONTACT_FIELD_LABELS: Readonly<Record<string, string>> = {
  type: 'Contact type',
  purposes: 'Contact purpose',
  occurredAt: 'Start time',
  endedAt: 'End time',
  location: 'Location details',
  locationCode: 'Contact location',
  direction: 'Initiated or received',
  completed: 'Attempted or completed',
  participantPersonIds: 'Involved persons',
  subjectPersonIds: 'Who the contact is about',
  otherPersons: 'Other persons',
  childSeenAlone: 'Child seen alone',
  inResidence: 'In residence',
  travelMinutes: 'Travel time',
  narrative: 'Notes',
  notes: 'Notes',
};

export function ruleFor(rules: readonly ConflictRule[], recordType: string, field: string): ConflictRuleAction {
  return (
    rules.find((r) => r.recordType === recordType && r.field === field)?.action ??
    rules.find((r) => r.recordType === recordType && r.field === '*')?.action ??
    'worker-chooses'
  );
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export interface MergeOutcome {
  /** The body to send as a new command on the server's version. */
  merged: Record<string, unknown>;
  /** Fields changed on both sides. */
  conflicts: FieldConflict[];
  /** Fields re-applied automatically (device-only changes). */
  reapplied: string[];
  /** True when nothing waits for the worker or an administrator. */
  settled: boolean;
}

export function mergeFields(
  recordType: string,
  base: Record<string, unknown>,
  device: Record<string, unknown>,
  server: Record<string, unknown>,
  rules: readonly ConflictRule[] = [],
  labels: Readonly<Record<string, string>> = CONTACT_FIELD_LABELS,
): MergeOutcome {
  const fields = new Set([...Object.keys(device), ...Object.keys(base)]);
  const merged: Record<string, unknown> = {};
  const conflicts: FieldConflict[] = [];
  const reapplied: string[] = [];
  for (const f of fields) {
    const b = base[f];
    const d = device[f];
    const s = server[f];
    if (same(d, b)) {
      if (s !== undefined && s !== null) merged[f] = s;
      continue;
    }
    if (same(s, b) || same(s, d)) {
      if (d !== undefined) merged[f] = d;
      if (!same(s, d)) reapplied.push(f);
      continue;
    }
    const action = ruleFor(rules, recordType, f);
    conflicts.push({ field: f, label: labels[f] ?? f, base: b ?? null, device: d ?? null, server: s ?? null, action });
    if (action === 'server-wins') {
      if (s !== undefined && s !== null) merged[f] = s;
    } else if (d !== undefined) merged[f] = d;
  }
  return { merged, conflicts, reapplied, settled: conflicts.every((c) => c.action === 'server-wins') };
}

/** Applies the worker's choices to a merged body. */
export function applyChoices(
  merged: Record<string, unknown>,
  conflicts: readonly FieldConflict[],
  choices: Readonly<Record<string, 'device' | 'server'>>,
): Record<string, unknown> {
  const out = { ...merged };
  for (const c of conflicts) {
    const pick = c.action === 'server-wins' ? 'server' : (choices[c.field] ?? 'device');
    const v = pick === 'server' ? c.server : c.device;
    if (v === null || v === undefined) delete out[c.field];
    else out[c.field] = v;
  }
  return out;
}

/** Plain-words rendering of a value for the side-by-side view. */
export function describeValue(v: unknown, people: ReadonlyMap<string, string> = new Map()): string {
  if (v === null || v === undefined || v === '') return '(empty)';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (Array.isArray(v)) return v.length ? v.map((x) => (typeof x === 'string' ? (people.get(x) ?? x) : describeValue(x, people))).join(', ') : '(none)';
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (Array.isArray(o.blocks)) {
      return (o.blocks as { lines: { text: string }[][] }[]).map((b) => b.lines.map((l) => l.map((s) => s.text).join('')).join('\n')).join('\n');
    }
    if (typeof o.name === 'string') return o.role ? `${o.name} (${o.role})` : o.name;
    return JSON.stringify(v);
  }
  return String(v);
}
