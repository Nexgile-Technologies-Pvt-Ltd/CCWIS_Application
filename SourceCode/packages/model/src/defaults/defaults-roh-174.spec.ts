import { evaluate } from '@ccwis/engine-rules';
import { validateResponse } from '@ccwis/engine-forms';
import { describe, expect, it } from 'vitest';
import {
  PATHWAY_ROUTING,
  PLAN_OF_SAFE_CARE,
  PRODUCT_DEFAULTS,
  ROH_SERVICE_CASE,
  SAFE_CARE_PLAN,
} from './index.js';

/** Increment 174: risk of harm and SEN open a service case; the CJAMS Plan of Safe Care. */
describe('increment 174 risk-of-harm service case and Plan of Safe Care', () => {
  it('risk of harm opens a service case; with SEN the SEN service case; IR and AR keep the CPS case', () => {
    const route = (pathway: string, sen: boolean) => evaluate(PATHWAY_ROUTING, { pathway, sen }).outputs[0];
    expect(route('roh', false)).toEqual({ caseKind: 'service', caseType: 'roh' });
    expect(route('roh', true)).toEqual({ caseKind: 'service', caseType: 'roh-sen' });
    expect(route('ir', true)).toMatchObject({ caseKind: 'investigation' });
    expect(route('ar', false)).toMatchObject({ caseKind: 'investigation' });
  });

  it('the case type: in-home program, the sub area by default, in-home tabs, response timer, no POSC to close', () => {
    const config = PRODUCT_DEFAULTS.rules.find((r) => r.key === 'casework.case-config')!;
    const row = (caseType: string) => evaluate(config, { caseType }).outputs[0]!;
    expect(row('roh')).toMatchObject({
      workflowKey: 'roh.service-case',
      programArea: 'in-home-services',
      subProgramArea: 'consolidated-services',
      safeCarePlan: false,
      responseTimer: true,
    });
    expect(row('roh-sen')).toMatchObject({ subProgramArea: 'services-to-family-and-children' });
    expect(String(row('roh').tabs)).toContain('safe-care');
    expect(ROH_SERVICE_CASE.transitions.find((t) => t.action === 'request-closure')?.guards).toEqual([
      'no-open-custody',
      'assessments-decided',
      'persons-confirmed',
      'service-logs-complete',
    ]);
  });

  it('the POSC: eight sections, the plan needs family members, the decision and the signature', () => {
    expect(PLAN_OF_SAFE_CARE.sections.map((s) => s.label)).toEqual([
      'Plan of Safe Care',
      'Section I: Local agency worker and newborn',
      'Section II: Plan of Safe Care team',
      'Section III: Family members and newborn health needs',
      'Section IV: Other services',
      'Section V: Summary',
      'Section VI: Additional comments',
      'Section VII: Disclaimer and consent for sharing of POSC and other information',
      'Section VIII: Service status decision',
    ]);
    const fields = validateResponse(PLAN_OF_SAFE_CARE, {}, () => []).map((e) => e.field);
    expect(fields).toEqual(
      expect.arrayContaining(['familyMembers', 'serviceStatusDecision', 'workerDate', 'workerSignature']),
    );
    expect(SAFE_CARE_PLAN.states.find((s) => s.key === 'submitted')?.label).toBe('Review');
    expect(SAFE_CARE_PLAN.transitions.find((t) => t.action === 'submit')?.guards).toEqual(['plan-recorded']);
  });

  it('every case type starts with a sub area its program area offers (the Assign Service Case dialog)', () => {
    const config = PRODUCT_DEFAULTS.rules.find((r) => r.key === 'casework.case-config')!;
    const subAreas = PRODUCT_DEFAULTS.rules.find((r) => r.key === 'casework.program-sub-areas')!;
    for (const when of config.rules.map((r) => r.when[0])) {
      if (!when || !('eq' in when)) continue;
      const row = evaluate(config, { caseType: when.eq }).outputs[0]!;
      const offered = evaluate(subAreas, { programArea: row['programArea'] ?? null }).outputs[0];
      const listed = String(offered?.['subProgramAreas'] ?? '');
      if (listed) expect(listed.split(','), String(row['caseLabel'])).toContain(row['subProgramArea']);
    }
  });
});
