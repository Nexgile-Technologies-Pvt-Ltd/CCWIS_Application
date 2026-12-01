import { describe, expect, it } from 'vitest';
import { assembleAssessmentContext, type AssessmentContextInput } from './assessment-context.js';

/** Increment 204: the per-person join of the assessment pre-fill context. Synthetic data only. */
const person = (id: string, givenName: string, birthDate: string | null) => ({
  id,
  personNumber: `SYN-${id}`,
  givenName,
  familyName: 'Synthfield',
  birthDate,
  birthDateEstimated: false,
  sex: null,
  county: null,
});

const input: AssessmentContextInput = {
  recordType: 'casework.service-case',
  caseId: 'case-1',
  caseNumber: 'SYN-SC-1',
  workerId: 'w',
  supervisorId: 's',
  headOfHouseholdPersonId: 'p1',
  program: null,
  members: [
    { personId: 'p1', roles: ['caregiver'], personRole: 'in-household' },
    { personId: 'c1', roles: ['child'], personRole: 'in-household' },
    { personId: 'gone', roles: ['child'], personRole: null },
  ],
  caps: [],
};

const base = {
  input,
  worker: { id: 'w', name: 'SYN Worker', email: null, phone: null },
  supervisor: null,
  summaries: [person('p1', 'Avery', '1990-01-01'), person('c1', 'Kit', '2018-05-05')],
  relationships: [{ personAId: 'p1', personBId: 'c1', aToB: 'Mother', bToA: 'Child' }],
  prefill: [
    {
      personId: 'c1',
      address: null,
      addressConfidential: true,
      phone: { type: 'mobile', value: '555-0100' },
      school: { name: 'SYN Elementary', grade: '2' },
      health: { summary: [{ type: 'allergy', description: 'SYN pollen' }], medications: [] },
    },
  ],
  assignments: [{ personId: 'c1', programArea: 'in-home', subProgramArea: null, startOn: '2026-10-01' }],
  care: new Map([
    [
      'c1',
      {
        permanencyPlan: null,
        custody: 'agency',
        placement: {
          resource: 'SYN Home',
          address: '1 SYN Way',
          setting: 'foster-home',
          startOn: '2026-10-02',
        },
      },
    ],
  ]),
};

describe('assembleAssessmentContext', () => {
  it('joins each person with the relationship to the head of household, pre-fill and care facts', () => {
    const v = assembleAssessmentContext({ ...base, health: true });
    expect(v.persons.map((p) => p.personId)).toEqual(['p1', 'c1']); // no summary, no person
    const [hoh, child] = v.persons;
    expect(hoh).toMatchObject({
      relationshipToHoh: 'Self',
      clientId: 'SYN-p1',
      custody: null,
      program: null,
    });
    expect(child).toMatchObject({
      relationshipToHoh: 'Child',
      addressConfidential: true,
      phone: { value: '555-0100' },
      school: { name: 'SYN Elementary', grade: '2' },
      custody: 'agency',
      placement: { resource: 'SYN Home' },
      program: { programArea: 'in-home' },
    });
    expect(hoh!.health).toEqual({ summary: [], medications: [] });
    expect(v.headOfHouseholdPersonId).toBe('p1');
    expect(v.program).toEqual({ programArea: 'in-home', subProgramArea: null });
    expect(v.healthIncluded).toBe(true);
  });

  it('leaves health out without the permission, even if a reader returned it', () => {
    const v = assembleAssessmentContext({ ...base, health: false });
    expect(v.persons.every((p) => p.health === null)).toBe(true);
    expect(v.healthIncluded).toBe(false);
  });

  it('drops a head of household who is not on the case', () => {
    const v = assembleAssessmentContext({
      ...base,
      input: { ...input, headOfHouseholdPersonId: 'stranger' },
      health: false,
    });
    expect(v.headOfHouseholdPersonId).toBeNull();
    expect(v.persons.every((p) => p.relationshipToHoh === null)).toBe(true);
  });
});
