import { describe, expect, it } from 'vitest';
import type {
  AssessmentContextPerson,
  AssessmentContextView,
  CaseView,
  ServiceCaseView,
} from '../core/api/ccwis-api';
import {
  ageOn,
  assessmentChildren,
  assessmentContext,
  mergeContext,
  peopleOptions,
  prefillContext,
} from './assessment-context';

/** Increment 204: the one assessment pre-fill context of both cases. Synthetic data only. */
const NOW = '2026-11-04T09:30';
const label = (table: string, key: string) => `${table}:${key}`;
const summary = (id: string, givenName: string, birthDate: string) => ({
  id,
  personNumber: `SYN-${id}`,
  givenName,
  familyName: 'Synthfield',
  birthDate,
  birthDateEstimated: false,
  sex: null,
  county: null,
});

const cps = {
  caseNumber: 'SYN-CPS-1',
  supervisor: { id: 's', name: 'SYN Supervisor' },
  intakeSummary: { headOfHouseholdPersonId: 'p1' },
  participants: [
    { personId: 'p1', roles: ['alleged-maltreator'], person: summary('p1', 'Avery', '1990-01-01') },
    { personId: 'c1', roles: ['alleged-victim'], person: summary('c1', 'Kit', '2018-11-05') },
  ],
  relationships: [{ id: 'r', personAId: 'p1', personBId: 'c1', type: 'parent' }],
} as unknown as CaseView;

const service = {
  caseNumber: 'SYN-SC-1',
  supervisor: { id: 's', name: 'SYN Supervisor' },
  members: [
    { personId: 'p1', roles: ['caregiver'], person: summary('p1', 'Avery', '1990-01-01') },
    { personId: 'c1', roles: ['child'], person: summary('c1', 'Kit', '2018-11-05') },
  ],
} as unknown as ServiceCaseView;

const person = (over: Partial<AssessmentContextPerson>): AssessmentContextPerson => ({
  personId: 'p1',
  clientId: 'SYN-p1',
  givenName: 'Avery',
  familyName: 'Synthfield',
  birthDate: '1990-01-01',
  sex: null,
  roles: ['caregiver'],
  personRole: 'in-household',
  relationshipToHoh: 'Self',
  address: {
    line1: '4 SYN Lane',
    line2: null,
    city: 'SYN Town',
    state: 'MN',
    postalCode: '55101',
    county: null,
  },
  addressConfidential: false,
  phone: { type: 'mobile', value: '555-0142' },
  school: null,
  health: null,
  program: { programArea: 'in-home', subProgramArea: null, startOn: '2026-10-01' },
  permanencyPlan: null,
  custody: null,
  placement: null,
  ...over,
});

const view: AssessmentContextView = {
  recordType: 'casework.service-case',
  caseId: 'case',
  caseNumber: 'SYN-SC-1',
  worker: { id: 'w', name: 'SYN Worker', email: 'worker@example.test', phone: null },
  supervisor: { id: 's', name: 'SYN Supervisor', email: null, phone: null },
  headOfHouseholdPersonId: 'p1',
  program: { programArea: 'in-home', subProgramArea: null },
  healthIncluded: true,
  persons: [
    person({}),
    person({
      personId: 'c1',
      clientId: 'SYN-c1',
      givenName: 'Kit',
      birthDate: '2018-11-05',
      roles: ['child'],
      relationshipToHoh: 'Child',
      address: null,
      addressConfidential: true,
      phone: null,
      school: { name: 'SYN Elementary', grade: 'grade-2' },
      health: {
        summary: [{ type: 'allergy', description: 'SYN pollen' }],
        medications: [{ description: 'SYN inhaler', psychotropic: false, provider: null }],
      },
      custody: 'agency',
      permanencyPlan: {
        primaryGoal: 'reunification',
        concurrentGoal: 'adoption',
        goalSetOn: '2026-10-01',
        targetOn: null,
      },
      placement: {
        resource: 'SYN Home',
        address: '9 SYN Road',
        setting: 'foster-home',
        startOn: '2026-10-02',
      },
    }),
  ],
};

describe('assessment context (increment 204)', () => {
  it('works out ages on the day', () => {
    expect(ageOn('2018-11-05', '2026-11-04')).toBe(7);
    expect(ageOn('2018-11-04', '2026-11-04')).toBe(8);
    expect(ageOn(null, '2026-11-04')).toBeNull();
  });

  it('keeps the increment 147 CPS keys', () => {
    const ctx = assessmentContext(cps, { displayName: 'SYN User', agencyName: 'SYN Agency' }, NOW, label);
    expect(ctx.values).toMatchObject({
      now: NOW,
      'case.number': 'SYN-CPS-1',
      'case.headOfHousehold': 'Avery Synthfield',
      'case.headOfHouseholdRelationship': 'relationship-type:parent',
      'case.supervisor': 'SYN Supervisor',
      'case.ldss': 'SYN Agency',
      'user.name': 'SYN User',
    });
    expect(ctx.rows?.['case.members']?.[0]).toMatchObject({ relationship: 'Self', dob: '1990-01-01' });
    expect(ctx.attributes?.['c1']).toEqual({ age: '7', clientId: 'SYN-c1', dob: '2018-11-05' });
  });

  it('serves the service case with the same builder and options', () => {
    const ctx = assessmentContext(service, null, NOW, label, view);
    expect(ctx.values?.['case.number']).toBe('SYN-SC-1');
    expect(ctx.values?.['case.headOfHousehold']).toBe('Avery Synthfield');
    expect(ctx.values?.['case.headOfHouseholdRelationship']).toBeNull();
    expect(peopleOptions(service)['case.children']).toEqual([{ key: 'c1', label: 'Kit Synthfield' }]);
    expect(assessmentChildren(cps, '2026-11-04').map((p) => p.personId)).toEqual(['c1']);
  });

  it('turns the server pre-fill into the documented keys, rows and attributes', () => {
    const ctx = prefillContext(view, NOW, label);
    expect(ctx.values).toMatchObject({
      'case.type': 'service',
      'case.program': 'program-area:in-home',
      'worker.name': 'SYN Worker',
      'worker.email': 'worker@example.test',
      'worker.phone': null,
      'supervisor.name': 'SYN Supervisor',
      'hoh.name': 'Avery Synthfield',
      'hoh.dob': '1990-01-01',
      'hoh.age': '36',
      'hoh.address': '4 SYN Lane, SYN Town, MN 55101',
      'hoh.phone': '555-0142',
    });
    expect(ctx.rows?.['person']?.map((r) => r['personId'])).toEqual(['p1', 'c1']);
    expect(ctx.rows?.['children']?.map((r) => r['personId'])).toEqual(['c1']);
    expect(ctx.attributes?.['c1']).toMatchObject({
      dob: '2018-11-05',
      age: '7',
      relationship: 'Child',
      address: 'Confidential address',
      school: 'SYN Elementary',
      grade: 'education-level:grade-2',
      custody: 'legal-custody:agency',
      permanencyPlan: 'permanency-goal:reunification',
      concurrentGoal: 'permanency-goal:adoption',
      placement: 'SYN Home',
      placementAddress: '9 SYN Road',
      healthSummary: 'SYN pollen',
      medications: 'SYN inhaler',
    });
  });

  it('increment 209: today, the program and plan start dates, and one row per medication', () => {
    const ctx = prefillContext(view, NOW, label);
    expect(ctx.values?.['today']).toBe('2026-11-04');
    expect(ctx.attributes?.['p1']?.['programStart']).toBe('2026-10-01');
    expect(ctx.attributes?.['c1']?.['permanencyPlanOn']).toBe('2026-10-01');
    expect(ctx.rows?.['medications']).toEqual([
      { personId: 'c1', youth: 'Kit Synthfield', medicationName: 'SYN inhaler', prescriber: '' },
    ]);
    expect(assessmentContext(cps, null, NOW, label).values?.['today']).toBe('2026-11-04');
  });

  it('leaves health empty when the server left it out', () => {
    const noHealth = {
      ...view,
      healthIncluded: false,
      persons: view.persons.map((p) => ({ ...p, health: null })),
    };
    const ctx = prefillContext(noHealth, NOW, label);
    expect(ctx.attributes?.['c1']?.['medications']).toBe('');
    expect(ctx.attributes?.['c1']?.['healthSummary']).toBe('');
    expect(ctx.rows?.['medications']).toEqual([]);
  });

  it('merges contexts: later values win, attributes merge per person', () => {
    const merged = mergeContext(
      { values: { a: '1', b: '1' }, attributes: { p: { age: '1', clientId: 'x' } } },
      { values: { b: '2' }, attributes: { p: { age: '2' } } },
    );
    expect(merged.values).toEqual({ a: '1', b: '2' });
    expect(merged.attributes).toEqual({ p: { age: '2', clientId: 'x' } });
  });
});
