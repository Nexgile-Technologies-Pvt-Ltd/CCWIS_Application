import { describe, expect, it } from 'vitest';
import type { AdoptionStepperView, AdoptionStop } from '../../../core/api/adoption-types';
import { adoptionActivity, needsPlacementAlert, stopMenu, stopRoute, stopStatus } from './adoption-stops';

const stop = (key: string, extra: Partial<AdoptionStop> = {}): AdoptionStop => ({
  key,
  order: 1,
  label: key,
  done: false,
  locked: false,
  waitingFor: [],
  ...extra,
});

/** Increment 280: the adoption planning page's stepper, rail and placement alert rules. */
describe('adoption planning stops', () => {
  it('a numbered menu with an icon on every stop, done ticked, waiting not started', () => {
    const [group] = stopMenu([
      stop('tpr-recommendation', { done: true }),
      stop('adoption-planning', { locked: true, waitingFor: ['TPR recommendation'] }),
      stop('agency-added'),
    ]);
    expect(group!.items.map((i) => [i.id, i.icon, i.marks])).toEqual([
      ['tpr-recommendation', 'flag', { done: true }],
      ['adoption-planning', 'list', { state: 'not-started' }],
      ['agency-added', 'topic', { state: 'in-progress' }],
    ]);
    expect(stopStatus(stop('x', { locked: true, waitingFor: ['TPR recommendation'] }))).toBe(
      'Waiting for: TPR recommendation',
    );
    expect(stopRoute('c1', 'a1')).toEqual([
      '/app/casework/cases',
      'c1',
      'adoption',
      'a1',
      'tpr-recommendation',
    ]);
  });

  it('asks about the pre-adoptive home unless the current placement is one (ADP1-34)', () => {
    const v = (placement: AdoptionStepperView['placement']) => ({ placement }) as AdoptionStepperView;
    expect(needsPlacementAlert(v(null))).toBe(true);
    expect(
      needsPlacementAlert(
        v({ providerName: 'SYN Home', preAdoptive: false, startOn: '2026-01-01', months: 3 }),
      ),
    ).toBe(true);
    expect(
      needsPlacementAlert(
        v({ providerName: 'SYN Home', preAdoptive: true, startOn: '2026-01-01', months: 3 }),
      ),
    ).toBe(false);
  });

  it("recent activity: this adoption's events and the court's TPR records, newest first", () => {
    const items = adoptionActivity(
      [
        { at: '2026-11-01T10:00:00Z', action: 'casework.adoption-started', detail: { adoptionId: 'a1' } },
        { at: '2026-11-02T10:00:00Z', action: 'casework.adoption-started', detail: { adoptionId: 'a2' } },
        {
          at: '2026-11-03T10:00:00Z',
          action: 'court.parental-rights-recorded',
          detail: {},
          actorName: 'SYN Worker',
        },
        { at: '2026-11-04T10:00:00Z', action: 'casework.viewed', detail: { adoptionId: 'a1' } },
        {
          at: '2026-11-05T10:00:00Z',
          action: 'casework.adoption-tpr-recommended',
          detail: { adoptionId: 'a1' },
        },
      ],
      'a1',
      (iso) => iso.slice(0, 10),
    );
    expect(items.map((i) => [i.title, i.detail])).toEqual([
      ['TPR recommended', '2026-11-05'],
      ['Parental rights recorded', '2026-11-03 · SYN Worker'],
      ['Adoption planning started', '2026-11-01'],
    ]);
  });
});
