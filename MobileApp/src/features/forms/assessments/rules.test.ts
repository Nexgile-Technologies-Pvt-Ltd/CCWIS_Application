import type { BriefcaseCase, CasePerson } from '@/core/api/types';
import type { FormDefinition } from '@/core/shared';
import { RISK_ASSESSMENT, SAFETY_ASSESSMENT } from '../../../../../SourceCode/packages/model/src/defaults/cps-ir.forms';
import { placeholderForm } from '../../../../../SourceCode/packages/model/src/defaults/assessments-templates';
import {
  MESSAGES,
  ageOnDay,
  agencyNow,
  assessmentChildren,
  assessmentContext,
  checkAnswers,
  coveredChildren,
  createBody,
  initialAnswers,
  optionLists,
  reviseBody,
  sameAnswers,
  sendBody,
  startableTemplates,
} from './rules';

const person = (id: string, roles: string[], birthDate: string | null): CasePerson => ({
  personId: id,
  roles,
  person: { id, personNumber: `P-${id}`, givenName: `Given${id}`, familyName: 'Synthetic', birthDate, sex: null, county: null },
  addresses: [],
  phones: [],
  photoDocumentId: null,
  alerts: [],
});

const PEOPLE = [
  person('a', ['alleged-victim', 'child'], '2017-05-14'),
  person('b', ['household-member'], '2010-01-01'),
  person('c', ['household-member'], '1990-01-01'),
  person('d', ['parent'], '1985-02-02'),
];

const CASE = {
  kind: 'cps',
  id: 'case-1',
  caseNumber: 'CPS-2026-0001',
  people: PEOPLE,
  supervisor: { id: 's', name: 'Casey Whitfield' },
  assessmentTemplates: [
    { template: 'safety', form: 'cps-ir.safety-assessment', perChild: true, offered: true },
    { template: 'risk-assessment-legacy', form: 'x', perChild: false, legacy: true },
    { template: 'mfira', form: 'y', perChild: false, offered: false },
  ],
} as unknown as BriefcaseCase;

const tables = [
  { key: 'safety-decision', version: 1, values: [{ key: 'safe', label: 'Safe' }, { key: 'unsafe', label: 'Unsafe' }] },
  { key: 'risk-level', version: 1, values: [{ key: 'low', label: 'Low' }] },
];

describe('assessment rules on the device (MOB-FORM-01, MOB-FORM-02)', () => {
  it('works out age on a day as the web does', () => {
    expect(ageOnDay('2010-06-15', '2026-06-14')).toBe(15);
    expect(ageOnDay('2010-06-15', '2026-06-15')).toBe(16);
    expect(ageOnDay(null, '2026-06-15')).toBeNull();
  });

  it('the children an assessment can be for: alleged victims, children and household members under 18 (CPS); the child role (service)', () => {
    expect(assessmentChildren('cps', PEOPLE, '2026-12-03').map((p) => p.personId)).toEqual(['a', 'b']);
    expect(assessmentChildren('service', PEOPLE, '2026-12-03').map((p) => p.personId)).toEqual(['a']);
    const lists = optionLists('cps', CASE, tables, '2026-12-03');
    expect(lists.get('case.children')).toEqual(['a', 'b']);
    expect(lists.get('case.persons')).toEqual(['a', 'b', 'c', 'd']);
    expect(lists.get('safety-decision')).toEqual(['safe', 'unsafe']);
  });

  it('formats now in the agency time zone as a form date-time', () => {
    expect(agencyNow(Date.parse('2026-12-03T15:04:00Z'), 'America/Chicago')).toBe('2026-12-03T09:04');
  });

  it('pre-fills only what the record supplies (the placeholder form names, nothing invented)', () => {
    const def = placeholderForm({ key: 'shelter-care-authorization', title: 'Shelter Care', group: 'placement-education', cps: true, inHome: true }) as FormDefinition;
    const ctx = assessmentContext(CASE, { displayName: 'Jordan Ellis', agencyName: 'Example County' }, '2026-12-03T09:04', (_t, k) => k);
    const answers = initialAnswers(def, ctx);
    expect(answers).toEqual({ completedBy: 'Jordan Ellis', supervisorName: 'Casey Whitfield', workerName: 'Jordan Ellis' });
    expect(initialAnswers(SAFETY_ASSESSMENT, ctx)).toEqual({});
  });

  it('a draft may leave required answers empty but not give wrong ones; a submit needs everything', () => {
    const lists = optionLists('cps', CASE, tables, '2026-12-03');
    expect(checkAnswers(SAFETY_ASSESSMENT, {}, lists, true)).toEqual([]);
    const submit = checkAnswers(SAFETY_ASSESSMENT, {}, lists, false);
    expect(submit.map((e) => e.field)).toEqual(expect.arrayContaining(['threatViolence', 'decision']));
    expect(submit.find((e) => e.field === 'threatViolence')!.message).toBe('Please select the safety threats observed, or No safety threats observed');
    const wrong = checkAnswers(SAFETY_ASSESSMENT, { decision: 'maybe' }, lists, true);
    expect(wrong).toEqual([expect.objectContaining({ field: 'decision', code: 'INVALID' })]);
    expect(checkAnswers(SAFETY_ASSESSMENT, { threatNone: true, decision: 'safe' }, lists, false)).toEqual([]);
    expect(checkAnswers(RISK_ASSESSMENT, { riskLevel: 'low' }, lists, true)).toEqual([]);
  });

  it('a choice whose option list is not on the device is left for CCWIS to check', () => {
    const lists = optionLists('cps', CASE, [], '2026-12-03');
    expect(checkAnswers(SAFETY_ASSESSMENT, { decision: 'whatever' }, lists, true)).toEqual([]);
  });

  it('a per-child assessment covers the child named with it; a submit needs one', () => {
    expect(coveredChildren(true, SAFETY_ASSESSMENT, {}, 'a', ['a', 'b'], false)).toEqual({ ids: ['a'], error: null });
    expect(coveredChildren(true, SAFETY_ASSESSMENT, {}, null, ['a', 'b'], true)).toEqual({ ids: [], error: null });
    const none = coveredChildren(true, SAFETY_ASSESSMENT, {}, null, ['a', 'b'], false);
    expect(none.error).toEqual({ field: 'childPersonId', code: 'REQUIRED', message: MESSAGES.chooseChild });
    expect(coveredChildren(true, SAFETY_ASSESSMENT, {}, 'd', ['a', 'b'], true).error?.message).toBe(MESSAGES.chooseChild);
    expect(coveredChildren(false, SAFETY_ASSESSMENT, {}, null, [], false)).toEqual({ ids: [], error: null });
  });

  it('offers templates that are offered and not legacy (assessment-lifecycle.ts startable)', () => {
    expect(startableTemplates(CASE).map((t) => t.template)).toEqual(['safety']);
  });

  it('builds the CCWIS request bodies: CPS names the type, the service case the template', () => {
    expect(createBody('cps', { template: 'safety', answers: { decision: 'safe' }, childPersonId: 'a', draft: true, supervisorId: null })).toEqual({
      type: 'safety',
      childPersonId: 'a',
      answers: { decision: 'safe' },
      draft: true,
    });
    expect(createBody('service', { template: 'shelter-care-authorization', answers: {}, childPersonId: null, draft: false, supervisorId: 's' })).toEqual({
      template: 'shelter-care-authorization',
      answers: {},
      supervisorId: 's',
    });
    expect(reviseBody('cps', { a: 1 }, 'a')).toEqual({ answers: { a: 1 } });
    expect(reviseBody('service', { a: 1 }, 'a')).toEqual({ answers: { a: 1 }, childPersonId: 'a' });
    expect(sendBody(null)).toEqual({});
  });

  it('compares answers by value, ignoring key order and undefined', () => {
    expect(sameAnswers({ a: 1, b: [1, { c: 'x' }] } as never, { b: [1, { c: 'x' }], a: 1, d: undefined } as never)).toBe(true);
    expect(sameAnswers({ a: 1 }, { a: 2 })).toBe(false);
    expect(sameAnswers(null, {})).toBe(true);
  });
});
