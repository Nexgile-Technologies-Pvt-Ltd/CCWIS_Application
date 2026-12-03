import type { OutboxItem } from '../db/repos/outbox';

/**
 * Picks the next batch to send (Spec, tech §6.5; MOB-SYNC-06, MOB-ATT-08):
 * - within a case, commands go in deviceSeq order;
 * - across cases, by priority: safety, CPS face-to-face contacts, other records, diagrams, files, audit;
 * - a command waits for the commands it depends on;
 * - a case whose item lost access or hit an idempotency mismatch pauses; other cases keep going;
 * - in low-bandwidth mode photos, video and audio wait unless the worker sends them;
 * - at most `maxCommands` commands and `maxBytes` bytes.
 */
export interface BatchOptions {
  now: number;
  maxCommands: number;
  maxBytes: number;
  lowBandwidth: boolean;
  /** Commands already tried in this cycle (dependency-pending), not resent in the same cycle. */
  exclude?: ReadonlySet<string>;
}

export const CASE_BLOCKING_REASONS: ReadonlySet<string> = new Set(['access-lost', 'idempotency-mismatch']);

const caseKey = (i: OutboxItem) => (i.caseKind && i.caseId ? `${i.caseKind}:${i.caseId}` : `none:${i.commandId}`);

export function isHeldForBandwidth(i: OutboxItem, lowBandwidth: boolean): boolean {
  return lowBandwidth && i.media && !i.sendNow;
}

/**
 * @param open items in state queued or attention (all cases), ordered by seq
 * @param applied command ids CCWIS has applied
 */
export function selectBatch(open: readonly OutboxItem[], applied: ReadonlySet<string>, opts: BatchOptions): OutboxItem[] {
  const byId = new Map(open.map((i) => [i.commandId, i]));
  const pausedCases = new Set(
    open.filter((i) => i.state === 'attention' && i.reason && CASE_BLOCKING_REASONS.has(i.reason)).map(caseKey),
  );
  const ready = (i: OutboxItem) =>
    i.state === 'queued' &&
    !(opts.exclude?.has(i.commandId) ?? false) &&
    (!i.nextAttemptAt || Date.parse(i.nextAttemptAt) <= opts.now) &&
    !isHeldForBandwidth(i, opts.lowBandwidth);

  const selected: OutboxItem[] = [];
  const chosen = new Set<string>();
  let bytes = 0;

  const dependsSatisfied = (i: OutboxItem): boolean =>
    i.dependsOn.every((d) => applied.has(d) || chosen.has(d) || !byId.has(d));

  const earlierInCaseDone = (i: OutboxItem): boolean => {
    for (const e of open) {
      if (e.seq >= i.seq) break;
      if (caseKey(e) !== caseKey(i) || chosen.has(e.commandId)) continue;
      if (e.state === 'attention') continue; // handled by dependencies and pausedCases
      // A held photo does not stop later text in its case; only its dependents wait (MOB-ATT-08).
      if (isHeldForBandwidth(e, opts.lowBandwidth) && !i.dependsOn.includes(e.commandId)) continue;
      return false;
    }
    return true;
  };

  const candidates = open.filter(ready).sort((a, b) => a.priority - b.priority || a.seq - b.seq);
  let added = true;
  while (added && selected.length < opts.maxCommands) {
    added = false;
    for (const c of candidates) {
      if (chosen.has(c.commandId) || pausedCases.has(caseKey(c))) continue;
      if (!dependsSatisfied(c) || !earlierInCaseDone(c)) continue;
      if (selected.length >= opts.maxCommands) break;
      if (selected.length > 0 && bytes + c.sizeBytes > opts.maxBytes) continue;
      selected.push(c);
      chosen.add(c.commandId);
      bytes += c.sizeBytes;
      added = true;
      // Restart so a higher-priority item unblocked by this one goes next.
      break;
    }
  }
  return selected;
}
