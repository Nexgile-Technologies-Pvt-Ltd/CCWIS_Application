import { evaluate } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { PRODUCT_DEFAULTS } from './index.js';

const table = (key: string) => PRODUCT_DEFAULTS.codeTables.find((t) => t.key === key)!;
const rule = (key: string) => PRODUCT_DEFAULTS.rules.find((r) => r.key === key)!;
const out = (key: string, facts: Record<string, string | null>) => evaluate(rule(key), facts).outputs[0]!;

/** Increment 190 (WP4): intake and in-home service-case fidelity defaults. */
describe('increment 190 intake and service-case defaults', () => {
  it('ROA-1: the five CJAMS purposes with their CJAMS labels', () => {
    expect(table('intake-purpose').values.map((v) => v.label)).toEqual([
      'Child Protective Services',
      'Information and Referral',
      'Kinship Navigation',
      'Request for Services',
      'ROA-CPS',
    ]);
  });

  it('ROA-39 and KIN-49: the kinship and ROA OOS cases close on the three CJAMS items', () => {
    const on = (setting: string, caseType: string | null) =>
      out('casework.closure-settings', { setting, caseType })['value'];
    for (const caseType of ['kin', 'roa-oos'])
      for (const extra of ['plan-approved', 'no-plan-pending', 'no-child-in-care', 'service-logs-complete'])
        expect(on(extra, caseType)).toBe(false);
    expect(on('persons-confirmed', 'kin')).toBe(true);
    expect(on('plan-approved', 'in-home')).toBe(true);
    expect(on('service-logs-complete', null)).toBe(true);
    expect(out('intake.case-routing', { purpose: 'roa-cps', source: 'out-of-state' })).toMatchObject({
      caseType: 'roa-oos',
    });
    expect(out('casework.case-config', { caseType: 'roa-oos' })).toMatchObject({
      programArea: 'in-home-services',
      workflowKey: 'rfs.service-case',
    });
  });

  it('KIN-41, KIN-40, KIN-44, SEN-44: header decision, program checklist, Note, medical conditions', () => {
    expect(out('casework.case-config', { caseType: 'kin' })['openDecision']).toBe('Accepted');
    expect(out('casework.case-config', { caseType: 'in-home' })['openDecision']).toBeUndefined();
    expect(out('casework.program-change', { programArea: 'kinship-navigation' })).toMatchObject({
      serviceLogsEnded: true,
    });
    expect(table('contact-type').values.map((v) => v.key)).toContain('note');
    expect(table('child-medical-condition').values.map((v) => v.label)).toEqual([
      'Prematurity',
      'SEN/Fetal Alcohol Spectrum Signs/Symptoms',
      'SEN/Positive Substance Screen',
      'SEN/Substance Withdrawal Symptoms',
    ]);
  });

  it('ROH-18 and KIN-32: the supervisor Status list; deactivation by responsibility', () => {
    expect(out('intake.purpose-fields', { purpose: 'cps' })['supervisorStatusTable']).toBe(
      'intake-supervisor-status',
    );
    expect(out('intake.purpose-fields', { purpose: 'kinship-navigation' })['supervisorStatusTable']).toBe('');
    expect(table('intake-supervisor-status').values).toEqual([{ key: 'accepted', label: 'Accepted' }]);
    const action = (responsibility: string) =>
      out('casework.user-deactivation', { responsibility })['action'];
    expect([action('family'), action('supervisor'), action('child')]).toEqual([
      'to-supervisor',
      'next-supervisor',
      'end',
    ]);
    expect(PRODUCT_DEFAULTS.workflows.map((w) => w.key)).toContain('casework.quick-person');
  });
});
