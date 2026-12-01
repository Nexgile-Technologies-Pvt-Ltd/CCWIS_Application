import { describe, expect, it } from 'vitest';
import type { ServiceCaseView } from '../../core/api/casework-types';
import { caseHeader } from './case-header';

const view = (over: Partial<ServiceCaseView>) =>
  ({
    id: 'syn-case',
    status: 'open',
    supervisor: { id: 'syn-sup', name: 'SYN Supervisor' },
    ...over,
  }) as ServiceCaseView;
const label = (_table: string, key: string) => key;

describe('caseHeader', () => {
  it('reads "In progress" while open, or the case type\'s own wording (KIN-41: "Accepted")', () => {
    expect(caseHeader(view({}), label).decision).toBe('In progress');
    expect(caseHeader(view({ openDecision: 'Accepted' }), label).decision).toBe('Accepted');
    expect(caseHeader(view({ status: 'closed', openDecision: 'Accepted' }), label).decision).toBe('Closed');
  });
});
