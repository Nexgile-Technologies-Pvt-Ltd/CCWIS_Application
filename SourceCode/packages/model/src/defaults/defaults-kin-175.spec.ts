import { evaluate } from '@ccwis/engine-rules';
import { validateResponse } from '@ccwis/engine-forms';
import { describe, expect, it } from 'vitest';
import { ASSIGNMENT_RULES, KIN_DETAILS, PRODUCT_DEFAULTS } from './index.js';

const table = (key: string) => PRODUCT_DEFAULTS.codeTables.find((t) => t.key === key)!;
const rule = (key: string) => PRODUCT_DEFAULTS.rules.find((r) => r.key === key)!;

/** Increment 175: the CJAMS Kinship Navigation form and the Assign Service Case rules. */
describe('increment 175 kinship navigation', () => {
  it('the form: I&R needs its sub type; the lists are the CJAMS ones; No asks the reason', () => {
    const fields = (answers: Record<string, string>) =>
      validateResponse(KIN_DETAILS, answers, (t) => table(t).values.map((v) => v.key)).map((e) => e.field);
    expect(fields({})).toEqual(['requestType']);
    expect(fields({ requestType: 'ir' })).toEqual(['irSubType']);
    expect(fields({ requestType: 'kinship-navigation-services' })).toEqual([]);
    expect(fields({ requestType: 'ir', irSubType: 'formal', serviceTypeRequested: 'not-a-service' })).toEqual(
      ['serviceTypeRequested'],
    );
    const keys = KIN_DETAILS.sections.flatMap((s) => s.fields.map((f) => f.key));
    expect(keys).not.toContain('caregiverRelationship');
    expect(keys).toContain('reasonNotReferring');
  });

  it('the Decision sub type and the case sub area come from the I&R Sub Type', () => {
    const fields = evaluate(rule('intake.purpose-fields'), { purpose: 'kinship-navigation' }).outputs[0];
    expect(fields?.['decisionSubTypes']).toBe('details:irSubType,requestType@kin-decision-subtype');
    expect(table('kin-decision-subtype').values.map((v) => v.label)).toEqual([
      'I&R Formal',
      'I&R Informal',
      'Kinship Navigation Services',
    ]);
    const route = evaluate(rule('intake.report-workflow'), { purpose: 'kinship-navigation' }).outputs[0];
    expect(route).toMatchObject({ workflowKey: 'kin.report', subProgramField: 'irSubType,program' });
    const areas = evaluate(rule('person.program-sub-areas'), { programArea: 'kinship-navigation' })
      .outputs[0];
    expect(areas?.['subAreas']).toBe('formal,informal,none');
    const config = evaluate(rule('casework.case-config'), { caseType: 'kin' }).outputs[0];
    expect(config).toMatchObject({ programEditable: false, subProgramArea: 'none' });
  });

  it('assignment rules: family worker first, one family worker, no primary worker by default', () => {
    const v = (setting: string) => evaluate(ASSIGNMENT_RULES, { setting }).outputs[0]?.['value'];
    expect([v('family-first'), v('one-family-worker'), v('offer-primary')]).toEqual([true, true, false]);
  });
});
