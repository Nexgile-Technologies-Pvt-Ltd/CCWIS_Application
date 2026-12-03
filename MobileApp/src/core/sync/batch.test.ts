import type { OutboxItem } from '../db/repos/outbox';
import { PRIORITY } from '../db/repos/outbox';
import { selectBatch } from './batch';
import { mergeFields, applyChoices } from './conflicts';
import { fullJitterMs } from './backoff';

let seq = 0;
function item(p: Partial<OutboxItem>): OutboxItem {
  seq += 1;
  return {
    seq,
    commandId: `c${seq}`,
    type: 'contact.record',
    caseKind: 'cps',
    caseId: 'case-a',
    recordId: `r${seq}`,
    dependsOn: [],
    baseVersion: null,
    priority: PRIORITY.record,
    payload: {},
    sizeBytes: 100,
    capturedAt: '2026-12-01T10:00:00-06:00',
    clockOffsetMs: 0,
    state: 'queued',
    attempts: 0,
    nextAttemptAt: null,
    lastError: null,
    reason: null,
    result: null,
    correlationId: null,
    media: false,
    sendNow: false,
    createdAt: '',
    updatedAt: '',
    ...p,
  } as OutboxItem;
}

const opts = { now: Date.parse('2026-12-01T16:00:00Z'), maxCommands: 25, maxBytes: 1024 * 1024, lowBandwidth: false };
const ids = (b: OutboxItem[]) => b.map((i) => i.commandId);

describe('batch selection (Spec tech §6.5, MOB-SYNC-06)', () => {
  beforeEach(() => {
    seq = 0;
  });

  it('sends safety first, then CPS face-to-face notes, records, diagrams, files and audit across cases', () => {
    const open = [
      item({ caseId: 'a', type: 'record.viewed', priority: PRIORITY.audit }),
      item({ caseId: 'b', type: 'file.attach', priority: PRIORITY.file }),
      item({ caseId: 'c', priority: PRIORITY.record }),
      item({ caseId: 'd', priority: PRIORITY.cpsFaceToFace }),
      item({ caseId: null, caseKind: null, type: 'safety.check-in', priority: PRIORITY.safety }),
    ];
    expect(ids(selectBatch(open, new Set(), opts))).toEqual(['c5', 'c4', 'c3', 'c2', 'c1']);
  });

  it('keeps device order within a case even when a later item has higher priority', () => {
    const open = [item({ priority: PRIORITY.audit, type: 'record.viewed' }), item({ priority: PRIORITY.cpsFaceToFace })];
    expect(ids(selectBatch(open, new Set(), opts))).toEqual(['c1', 'c2']);
  });

  it('waits for dependencies and for retry times', () => {
    const a = item({ caseId: 'x', nextAttemptAt: '2026-12-01T17:00:00Z' });
    const b = item({ caseId: 'y', dependsOn: ['c1'] });
    const c = item({ caseId: 'z' });
    expect(ids(selectBatch([a, b, c], new Set(), opts))).toEqual(['c3']);
    expect(ids(selectBatch([b, c], new Set(['c1']), opts))).toEqual(['c2', 'c3']);
  });

  it('pauses a case after lost access, other cases keep going', () => {
    const open = [item({ caseId: 'a', state: 'attention', reason: 'access-lost' }), item({ caseId: 'a' }), item({ caseId: 'b' })];
    expect(ids(selectBatch(open, new Set(), opts))).toEqual(['c3']);
  });

  it('a refusal does not stop later work in the same case', () => {
    const open = [item({ caseId: 'a', state: 'attention', reason: 'rejected' }), item({ caseId: 'a' })];
    expect(ids(selectBatch(open, new Set(), opts))).toEqual(['c2']);
  });

  it('holds photos in low-bandwidth mode but not the text after them (MOB-ATT-08)', () => {
    const photo = item({ type: 'file.attach', media: true, priority: PRIORITY.file });
    const note = item({});
    const complete = item({ type: 'file.complete', dependsOn: ['c1'], priority: PRIORITY.file });
    expect(ids(selectBatch([photo, note, complete], new Set(), { ...opts, lowBandwidth: true }))).toEqual(['c2']);
    const sendNow = { ...photo, sendNow: true };
    expect(ids(selectBatch([sendNow, note, complete], new Set(), { ...opts, lowBandwidth: true }))).toEqual(['c1', 'c2', 'c3']);
  });

  it('respects the command and byte limits', () => {
    const open = Array.from({ length: 30 }, (_, i) => item({ caseId: `k${i}`, sizeBytes: 100_000 }));
    expect(selectBatch(open, new Set(), opts)).toHaveLength(10);
    expect(selectBatch(open, new Set(), { ...opts, maxBytes: 10_000_000 })).toHaveLength(25);
    // One oversized item still goes alone.
    expect(selectBatch([item({ sizeBytes: 5_000_000 })], new Set(), opts)).toHaveLength(1);
  });
});

describe('field-by-field merge (MOB-SYNC-05)', () => {
  const base = { type: 'phone', travelMinutes: 10, locationCode: 'school', notes: 'a' };

  it('re-applies device-only changes and keeps server-only changes', () => {
    const out = mergeFields('contact', base, { ...base, travelMinutes: 20 }, { ...base, locationCode: 'hospital' });
    expect(out.merged).toEqual({ type: 'phone', travelMinutes: 20, locationCode: 'hospital', notes: 'a' });
    expect(out.reapplied).toEqual(['travelMinutes']);
    expect(out.settled).toBe(true);
  });

  it('lets the worker choose by default, or applies the agency rule', () => {
    const device = { ...base, notes: 'device' };
    const server = { ...base, notes: 'server' };
    const out = mergeFields('contact', base, device, server);
    expect(out.conflicts).toEqual([{ field: 'notes', label: 'Notes', base: 'a', device: 'device', server: 'server', action: 'worker-chooses' }]);
    expect(out.settled).toBe(false);
    expect(applyChoices(out.merged, out.conflicts, { notes: 'server' }).notes).toBe('server');
    expect(applyChoices(out.merged, out.conflicts, {}).notes).toBe('device');
    const ruled = mergeFields('contact', base, device, server, [{ recordType: 'contact', field: '*', action: 'server-wins' }]);
    expect(ruled.settled).toBe(true);
    expect(ruled.merged.notes).toBe('server');
    // The device value is never discarded: it stays in the conflict record.
    expect(ruled.conflicts[0]!.device).toBe('device');
  });
});

describe('backoff (Spec tech §3.2)', () => {
  it('uses full jitter between 5 s and 15 min', () => {
    expect(fullJitterMs(1, 5, 900, () => 0)).toBeGreaterThanOrEqual(5000);
    expect(fullJitterMs(20, 5, 900, () => 0.999999)).toBeLessThanOrEqual(900_000);
    expect(fullJitterMs(3, 5, 900, () => 0.999999)).toBeLessThanOrEqual(40_000);
  });
});
