import { evaluate } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { CASE_ROUTING, CLOSURE_CUSTODY, FACE_TO_FACE_SCOPE, PRODUCT_DEFAULTS } from './index.js';

/** Intake routing, closure and intake purpose defaults (split from defaults.spec.ts at 400 lines). */
describe('intake case routing (increment 119; CJAMS ROA-CPS)', () => {
  it('in state closes at intake, out of state opens a service case, other purposes keep their routing', () => {
    const route = (purpose: string, source: string) => evaluate(CASE_ROUTING, { purpose, source }).outputs[0];
    expect(route('roa-cps', 'in-state')).toMatchObject({ caseKind: 'none' });
    expect(route('roa-cps', 'out-of-state')).toMatchObject({ caseKind: 'service', caseType: 'roa-oos' });
    expect(route('roa-cps', 'court')).toMatchObject({ caseKind: '' });
    expect(route('cps', '')).toMatchObject({ caseKind: '' });
  });
});

describe('closure custody and face-to-face scope (increment 121; CJAMS checklists)', () => {
  it('custody with the agency or another public agency blocks closing; a parent or relative does not', () => {
    const blocks = (custodian: string) => evaluate(CLOSURE_CUSTODY, { custodian }).outputs[0]?.['blocks'];
    expect([blocks('agency'), blocks('other-agency'), blocks('parent'), blocks('relative')]).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });
  it('increment 148: CPS offers an anonymous reporter; CPS and RFS need the History Clearance Information', () => {
    const table = PRODUCT_DEFAULTS.rules.find((r) => r.key === 'intake.purpose-fields')!;
    const out = (purpose: string) => evaluate(table, { purpose }).outputs[0];
    expect(out('cps')).toMatchObject({ anonymousReporter: true, historyClearanceRequired: true });
    expect(out('request-for-services')).toMatchObject({
      anonymousReporter: false,
      historyClearanceRequired: true,
      decisionSubTypes: 'details:rfsTypes',
    });
    // Increment 173 (CJAMS suites): ROA-CPS, I&R and kinship need the History Clearance Information.
    expect(out('information-referral')).toMatchObject({
      historyClearanceRequired: true,
      decisionSubTypes: 'purpose',
      reporterBlock: 'requester',
      workerStatusTable: 'ir-worker-status',
      workerStatusFixed: true,
    });
    expect(out('roa-cps')).toMatchObject({
      historyClearanceRequired: true,
      decisionSubTypes: 'complaint',
      complaintType: 'roa-cps',
      workerStatusFixed: true,
      recommendationTable: 'roa-recommendation',
      recommendationFixed: true,
    });
    expect(out('kinship-navigation')).toMatchObject({ historyClearanceRequired: true });
    expect(out('something-else')).toMatchObject({ historyClearanceRequired: false });
    const channel = PRODUCT_DEFAULTS.codeTables.find((t) => t.key === 'report-channel')!;
    expect(channel.values.map((v) => v.label)).toEqual([
      'E-mail',
      'Face to Face',
      'Fax',
      'Hand Delivered',
      'Other',
      'Phone',
      'Portal',
      'Postal Mail',
      'ROA',
      'Social Media',
      'Uniform Incident Report',
    ]);
    for (const key of [
      'cps-ir.report',
      'rfs.report',
      'roa-cps.report',
      'info-referral.report',
      'kin.report',
    ]) {
      const wf = PRODUCT_DEFAULTS.workflows.find((w) => w.key === key)!;
      expect(wf.transitions.find((t) => t.action === 'submit')?.guards).toContain(
        'history-clearance-recorded',
      );
    }
  });
  it('the initial contact caregiver and household children must be seen by default', () => {
    const on = (setting: string) => evaluate(FACE_TO_FACE_SCOPE, { setting }).outputs[0]?.['value'];
    expect([on('initial-contact-caregiver'), on('household-children'), on('anything-else')]).toEqual([
      true,
      true,
      false,
    ]);
  });
});
