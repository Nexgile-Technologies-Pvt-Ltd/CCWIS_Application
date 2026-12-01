import { describe, expect, it } from 'vitest';
import { caseConnectLink } from './case-connect.js';

describe('Increment 225: the approval link of a case request', () => {
  const read = ['investigation.case.read', 'workflow.approval.decide'];

  it('opens a Case connect review on its case with the Case Connect dialog', () => {
    expect(
      caseConnectLink('SYN-case-1', read, {
        subjectType: 'investigation.case-request.service-connection',
        subjectId: 'SYN-request-1',
      }),
    ).toBe('/app/investigation/cases/SYN-case-1?connect=SYN-request-1');
  });

  it('keeps the case page for the other requests and for a viewer who cannot read the case', () => {
    expect(
      caseConnectLink('SYN-case-1', read, {
        subjectType: 'investigation.case-request.pathway-change',
        subjectId: 'SYN-request-2',
      }),
    ).toBeUndefined();
    expect(
      caseConnectLink('SYN-case-1', ['workflow.approval.decide'], {
        subjectType: 'investigation.case-request.service-connection',
        subjectId: 'SYN-request-1',
      }),
    ).toBeUndefined();
    expect(caseConnectLink('SYN-case-1', read)).toBeUndefined();
  });
});
