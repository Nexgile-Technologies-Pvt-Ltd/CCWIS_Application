import { APPROVAL_24H } from '@ccwis/model';
import { describe, expect, it } from 'vitest';
import { APPROVAL_24H_RULE, approvalWithin, assessmentApprovalLink } from './approval-urgency.js';

const submittedAt = new Date('2026-11-04T09:00:00.000Z');
const facts = (kind: string, template: string, result: string) => ({ kind, template, result, submittedAt });

describe('work.approval-24h (increment 202, A-12)', () => {
  it('is the product default rule the service reads', () => {
    expect(APPROVAL_24H.key).toBe(APPROVAL_24H_RULE);
  });

  it('flags an unsafe safety decision on either case, 24 hours from submission', () => {
    for (const kind of ['investigation.assessment', 'casework.assessment'])
      expect(approvalWithin(APPROVAL_24H, facts(kind, 'safe-c', 'unsafe'))).toEqual({
        hours: 24,
        reason: 'Unsafe safety decision',
        by: '2026-11-05T09:00:00.000Z',
      });
  });

  it('flags a high or very high risk level', () => {
    for (const result of ['high', 'very-high'])
      expect(approvalWithin(APPROVAL_24H, facts('investigation.assessment', 'mfira', result))).toMatchObject({
        hours: 24,
        reason: 'High or very high risk level',
      });
  });

  it('does not flag other results, results of other kinds, or a tenant without the rule', () => {
    for (const result of ['safe', 'conditionally-safe-plan', 'moderate', 'low', ''])
      expect(approvalWithin(APPROVAL_24H, facts('casework.assessment', 'mfira', result))).toBeNull();
    expect(approvalWithin(APPROVAL_24H, facts('casework.service-plan', '', 'unsafe'))).toBeNull();
    expect(approvalWithin(null, facts('casework.assessment', 'safe-c', 'unsafe'))).toBeNull();
  });

  it('is data: an agency row flags a template whatever its result, with its own hours', () => {
    const agency = {
      ...APPROVAL_24H,
      version: 2,
      rules: [
        {
          id: 'shelter',
          when: [{ any: true as const }, { eq: 'shelter-care-authorization' }, { any: true as const }],
          then: { hours: 12, reason: 'Shelter care hearing' },
        },
        ...APPROVAL_24H.rules,
      ],
    };
    expect(approvalWithin(agency, facts('casework.assessment', 'shelter-care-authorization', ''))).toEqual({
      hours: 12,
      reason: 'Shelter care hearing',
      by: '2026-11-04T21:00:00.000Z',
    });
  });
});

describe('assessmentApprovalLink (increment 202, A-13)', () => {
  const subject = { subjectType: 'casework.assessment', subjectId: 'SYN-assessment-1' };

  it('opens the instance on its case for a viewer who can read the case', () => {
    expect(
      assessmentApprovalLink('casework.service-case', 'casework.case.read')(
        'case-1',
        ['casework.case.read'],
        subject,
      ),
    ).toBe('/app/casework/cases/case-1?assessment=SYN-assessment-1');
    expect(
      assessmentApprovalLink('investigation.case', 'investigation.case.read')(
        'case-2',
        ['investigation.case.read'],
        subject,
      ),
    ).toBe('/app/investigation/cases/case-2?assessment=SYN-assessment-1');
  });

  it('gives no link to a viewer who cannot open the case, and the case page without a subject', () => {
    const link = assessmentApprovalLink('casework.service-case', 'casework.case.read');
    expect(link('case-1', ['workflow.approval.decide'], subject)).toBe('');
    expect(link('case-1', ['casework.case.read'])).toBeUndefined();
  });
});
