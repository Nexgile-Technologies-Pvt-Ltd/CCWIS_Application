import { ValidationError } from '@ccwis/contracts';
import { describe, expect, it } from 'vitest';
import { type NotificationTemplate, mergeFields, render } from './template.js';

const assigned: NotificationTemplate = {
  key: 'synthetic.case-assigned',
  version: 2,
  channels: ['email', 'in-app'],
  subject: 'New assignment {{ caseNumber }}',
  body: 'Case {{caseNumber}} was assigned to you. Response due {{ dueDate }}.',
};

describe('notification engine v0 conformance', () => {
  it('lists merge fields once each', () => {
    expect(mergeFields(assigned)).toEqual(['caseNumber', 'dueDate']);
  });

  it('renders with the template key and version recorded', () => {
    const out = render(assigned, { caseNumber: 'SYN-C-0001', dueDate: '2026-10-08' });
    expect(out).toMatchObject({
      templateKey: 'synthetic.case-assigned',
      templateVersion: 2,
      subject: 'New assignment SYN-C-0001',
      body: 'Case SYN-C-0001 was assigned to you. Response due 2026-10-08.',
    });
  });

  it('refuses to send a notice with a blank merge field', () => {
    expect(() => render(assigned, { caseNumber: 'SYN-C-0001' })).toThrow(ValidationError);
  });
});
