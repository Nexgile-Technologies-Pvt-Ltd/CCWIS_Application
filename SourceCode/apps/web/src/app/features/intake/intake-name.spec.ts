import { describe, expect, it } from 'vitest';
import { intakeName } from './intake-name';

describe('intakeName (CPS-031, CPS-034)', () => {
  const victim = { roles: ['alleged-victim'], person: { givenName: 'SYN Avery', familyName: 'Testcase' } };
  const mother = {
    roles: ['alleged-maltreator'],
    person: { givenName: 'SYN Jordan', familyName: 'Testcase' },
  };
  it('is the head of household first', () => {
    expect(intakeName({ participants: [victim, { ...mother, headOfHousehold: true }] })).toBe(
      'SYN Jordan Testcase',
    );
  });
  it('else the first alleged victim, else the first person', () => {
    expect(intakeName({ participants: [mother, victim] })).toBe('SYN Avery Testcase');
    expect(intakeName({ participants: [mother] })).toBe('SYN Jordan Testcase');
  });
  it('is empty while nobody is on the report', () => {
    expect(intakeName({ participants: [] })).toBe('');
    expect(intakeName(null)).toBe('');
  });
});
