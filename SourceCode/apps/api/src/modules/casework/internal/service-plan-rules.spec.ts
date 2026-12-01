import { describe, expect, it } from 'vitest';
import { childrenStillAtHome } from './service-plan-rules.js';

/** OOH-38 (B12): candidacy is for children still at home. */
describe('the children who need a candidacy determination', () => {
  const home = { personId: 'SYN-home' };
  const placed = { personId: 'SYN-placed' };
  const requested = { personId: 'SYN-requested' };

  it('leaves out children with an approved removal in care or with an exit requested', () => {
    expect(
      childrenStillAtHome(
        [home, placed, requested],
        [
          { childPersonId: placed.personId, status: 'in-care' },
          { childPersonId: requested.personId, status: 'exit-requested' },
        ],
      ),
    ).toEqual([home]);
  });

  it('keeps a child whose removal is only drafted or submitted, or has ended', () => {
    expect(
      childrenStillAtHome(
        [home, placed],
        [
          { childPersonId: home.personId, status: 'submitted' },
          { childPersonId: placed.personId, status: 'ended' },
        ],
      ),
    ).toEqual([home, placed]);
  });
});
