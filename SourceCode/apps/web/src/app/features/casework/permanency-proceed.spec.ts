import { describe, expect, it } from 'vitest';
import type { PermanencyPlanView, ServiceCaseView } from '../../core/api/casework-types';
import { latestPlans, proceedDestination, unplacedChildren } from './permanency-proceed';

/** Increment 265: the Proceed destination, the children with no placement and the latest plans. */
describe('permanency proceed helpers', () => {
  it('Proceed opens guardianship planning (increment 268) and adoption planning (increment 280)', () => {
    expect(proceedDestination('SYN-case', 'guardianship', 'SYN-child')).toEqual({
      kind: 'route',
      commands: ['/app/casework/cases', 'SYN-case', 'guardianship'],
      queryParams: { child: 'SYN-child' },
    });
    expect(proceedDestination('SYN-case', 'adoption', 'SYN-child')).toEqual({
      kind: 'route',
      commands: ['/app/casework/cases', 'SYN-case', 'adoption'],
      queryParams: { child: 'SYN-child' },
    });
  });

  it('a child with no approved placement in an open removal has no plan yet', () => {
    const member = (personId: string, roles = ['child']) => ({ personId, roles });
    const removal = (childPersonId: string, status: string, placement: string) => ({
      childPersonId,
      status,
      placements: [{ status: placement }],
    });
    const c = {
      members: [member('SYN-a'), member('SYN-b'), member('SYN-c'), member('SYN-p', ['parent'])],
      removals: [
        removal('SYN-a', 'in-care', 'approved'),
        removal('SYN-b', 'in-care', 'submitted'),
        removal('SYN-c', 'ended', 'approved'),
      ],
    } as unknown as ServiceCaseView;
    expect(unplacedChildren(c).map((m) => m.personId)).toEqual(['SYN-b', 'SYN-c']);
  });

  it('the latest version of each child, newest first', () => {
    const plan = (id: string, childPersonId: string, versionNo: number) =>
      ({ id, childPersonId, versionNo }) as PermanencyPlanView;
    expect(
      latestPlans([plan('a1', 'SYN-a', 1), plan('b1', 'SYN-b', 1), plan('a2', 'SYN-a', 2)]).map((p) => p.id),
    ).toEqual(['a2', 'b1']);
  });
});
