import { describe, expect, it } from 'vitest';
import { prefillOptions } from './assessment-context';
import { StepDrafts } from './assessment-step-drafts';
import { approvalTrail } from './assessment-trail';

/** Increment 206: the host wiring's pure parts (step drafts, approval trail, jurisdiction options). */
describe('assessment host wiring (increment 206)', () => {
  it('a step save creates the draft first, then revises the same instance', async () => {
    const drafts = new StepDrafts();
    const calls: string[] = [];
    const ops = (id = 'SYN-A1') => ({
      create: async () => {
        calls.push('create');
        return { id };
      },
      revise: async (i: { id: string; version?: number | null }) => {
        calls.push(`revise ${i.id}@${i.version}`);
      },
    });
    await drafts.save([], ops());
    expect(drafts.id()).toBe('SYN-A1');
    // Once the reloaded case lists the new instance, the next save revises it.
    await drafts.save([{ id: 'SYN-A1', version: 2 }], ops());
    expect(calls).toEqual(['create', 'revise SYN-A1@2']);
    // An instance opened for editing is revised from the first save.
    drafts.adopt('SYN-B1');
    await drafts.save([{ id: 'SYN-B1', version: 5 }], ops());
    expect(calls.at(-1)).toBe('revise SYN-B1@5');
    drafts.adopt(null);
    expect(drafts.find([{ id: 'SYN-B1' }])).toBeUndefined();
  });

  it('the approval trail reads the history in words, with the note on the latest decision', () => {
    const trail = approvalTrail(
      [
        { at: '2026-11-01T10:00:00Z', by: 'SYN Worker', status: 'submitted' },
        { at: '2026-11-02T10:00:00Z', by: 'SYN Supervisor', status: 'returned' },
        { at: '2026-11-03T10:00:00Z', by: 'SYN Worker', status: 'resubmitted' },
      ],
      'SYN: add the second client.',
      (iso) => iso.slice(0, 10),
    );
    expect(trail.map((t) => [t.at, t.actor, t.action, t.comment ?? null])).toEqual([
      ['2026-11-01', 'SYN Worker', 'Submitted', null],
      ['2026-11-02', 'SYN Supervisor', 'Rejected', 'SYN: add the second client.'],
      ['2026-11-03', 'SYN Worker', 'Submitted again', null],
    ]);
    expect(approvalTrail([], null, (x) => x)).toEqual([]);
  });

  it('the jurisdictions from the pre-fill are the option list org.counties', () => {
    expect(prefillOptions(null)).toEqual({ 'org.counties': [] });
    expect(
      prefillOptions({
        jurisdictions: [{ id: 'SYN-OU-1', name: 'Demo County 1' }],
      } as unknown as Parameters<typeof prefillOptions>[0]),
    ).toEqual({ 'org.counties': [{ key: 'SYN-OU-1', label: 'Demo County 1' }] });
  });
});
