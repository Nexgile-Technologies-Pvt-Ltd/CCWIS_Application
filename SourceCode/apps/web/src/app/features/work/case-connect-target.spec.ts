// approvals.component.ts imports Angular components: load the JIT compiler first.
import '@angular/compiler';
import { describe, expect, it } from 'vitest';
import { caseConnectTarget } from './approvals.component';

describe('Increment 225: the Case connect review link', () => {
  it('names the CPS case and the request', () => {
    expect(caseConnectTarget('/app/investigation/cases/SYN-case-1?connect=SYN-request-1')).toEqual({
      caseId: 'SYN-case-1',
      requestId: 'SYN-request-1',
    });
  });

  it('is null for every other item', () => {
    expect(caseConnectTarget('/app/investigation/cases/SYN-case-1')).toBeNull();
    expect(caseConnectTarget('/app/investigation/cases/SYN-case-1?assessment=SYN-a')).toBeNull();
    expect(caseConnectTarget('/app/casework/cases/SYN-case-1?connect=SYN-r')).toBeNull();
    expect(caseConnectTarget('')).toBeNull();
  });
});
