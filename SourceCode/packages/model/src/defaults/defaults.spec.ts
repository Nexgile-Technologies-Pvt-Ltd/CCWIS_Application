import { validateDefinition } from '@ccwis/engine-workflow';
import { evaluate } from '@ccwis/engine-rules';
import { decisionField, liveDecision, validateResponse } from '@ccwis/engine-forms';
import { describe, expect, it } from 'vitest';
import {
  CASE_WORKFLOW,
  CPS_AR_ASSESSMENT,
  CPS_ROH_SERVICE_CASE,
  INFO_REFERRAL_REPORT,
  REPORT_WORKFLOW,
  ROA_CPS_REPORT,
  ROA_SCREENING_RESPONSE,
  EXPUNGEMENT_PERIOD,
  PATHWAY_ELIGIBILITY,
  MALTREATMENT_CATEGORY,
  PRODUCT_DEFAULTS,
  ROLE_GRANTS,
  SCREENING_RESPONSE,
  SDM_FORMS,
  SDM_ITEM_EFFECT,
  SDM_DERIVED,
  SAFE_C_DECISION,
  MFIRA_LEVEL,
  MFIRA_FINAL,
  ASSESSMENT_CATALOGUE,
  TIMER_DURATIONS,
} from './index.js';

/** Facts for a report screened without the SDM tool (screened as v2 was). */
const NO_SDM = {
  sdm: 'not-done',
  sdmHours: 999,
  pathwayIr: false,
  screenInOverride: false,
  screenOutOverride: false,
};
const SDM = (sdm: string, sdmHours: number, extra: object = {}) =>
  evaluate(SCREENING_RESPONSE, {
    immediate: false,
    fatality: false,
    hasAbuse: false,
    youngestAge: 6,
    onlyRiskOfHarm: false,
    ...NO_SDM,
    sdm,
    sdmHours,
    ...extra,
  });

describe('CJAMS assessments (increment 91)', () => {
  const safe = (f: object) =>
    evaluate(SAFE_C_DECISION, {
      danger1to16: false,
      danger17to18: false,
      planSigned: false,
      staffingDone: false,
      reasonNoPlan: false,
      reasonOutOfHome: false,
      reasonNotAgreed: false,
      reasonCannotAddress: false,
      ...f,
    }).outputs[0]?.['decision'];
  it('SAFE-C decision follows the danger influences, the signed plan and the unsafe reasons', () => {
    expect(safe({})).toBe('safe');
    expect(safe({ danger1to16: true })).toBe('unsafe');
    expect(safe({ danger1to16: true, planSigned: true })).toBe('conditionally-safe-plan');
    expect(safe({ danger1to16: true, planSigned: true, reasonNotAgreed: true })).toBe('unsafe');
    expect(safe({ danger17to18: true, staffingDone: true })).toBe('conditionally-safe-staffing');
    expect(safe({ danger17to18: true })).toBe('unsafe');
    expect(safe({ reasonCannotAddress: true })).toBe('unsafe');
    expect(safe({ reasonOutOfHome: true })).toBe('unsafe');
  });
  it('SAFE-C facts and the live decision come from the plan grid and signatures (increment 146)', () => {
    const form = PRODUCT_DEFAULTS.forms.find((f) => f.key === 'cps-ir.safe-c')!;
    const field = {
      ...decisionField(form)!,
      decision: { ...decisionField(form)!.decision!, resolved: SAFE_C_DECISION },
    };
    const answers = { d6: 'yes', d12: 'yes', signers: [{ name: 'SYN Parent', title: 'Alleged Maltreator' }] };
    // Video v1 @47m54s: conditionally safe is shown while the plan is still being written.
    expect(liveDecision(form, field, answers)).toBe('conditionally-safe-plan');
    expect(liveDecision(form, field, { ...answers, signers: [{ refused: true }] })).toBe('unsafe');
    expect(liveDecision(form, field, { d1: 'no' })).toBe('safe');
    expect(liveDecision(form, field, { d1: 'no', safetyDecision: 'unsafe' })).toBe('unsafe');
    const errors = validateResponse(form, {
      ...answers,
      initiatedOn: '2026-10-08',
      completedOn: '2026-10-08',
    });
    expect(errors.filter((e) => e.field?.startsWith('plan.')).map((e) => e.field)).toContain(
      'plan.d12.responsible',
    );
    expect(errors.find((e) => e.field === 'plan.d12.responsible')?.message).toBe(
      'Please enter Responsible Parties',
    );
    expect(errors.find((e) => e.field === 'signers.0.signature')?.message).toBe(
      'Please fill out this field.',
    );
  });
  it('MFIRA level bands and overrides', () => {
    const level = (neglect: number, abuse: number) =>
      evaluate(MFIRA_LEVEL, { neglect, abuse }).outputs[0]?.['level'];
    expect([level(0, 1), level(2, 0), level(5, 0), level(9, 0), level(0, 8)]).toEqual([
      'low',
      'moderate',
      'high',
      'very-high',
      'very-high',
    ]);
    const final = (scored: string, policy: boolean, discretionary: boolean) =>
      evaluate(MFIRA_FINAL, { scored, policy, discretionary }).outputs[0]?.['level'];
    expect([
      final('low', false, true),
      final('high', false, true),
      final('low', true, false),
      final('moderate', false, false),
    ]).toEqual(['moderate', 'very-high', 'very-high', 'moderate']);
  });
  it('every assessment type is in the catalogue', () => {
    const types = PRODUCT_DEFAULTS.codeTables
      .filter((t) => t.key === 'assessment-type' || t.key === 'inhome-assessment-type')
      .flatMap((t) => t.values.map((v) => v.key));
    for (const template of types)
      expect(evaluate(ASSESSMENT_CATALOGUE, { template }).outputs[0], template).toBeDefined();
  });
  it('the increment 107 out-of-home form still ships for its instances; 211 replaced it (increment 211)', () => {
    const ohp = PRODUCT_DEFAULTS.forms.find((f) => f.key === 'cps-ir.safe-c-ohp')!;
    expect(evaluate(ASSESSMENT_CATALOGUE, { template: 'safe-c-ohp' }).outputs[0]).toMatchObject({
      form: 'assessment.safety-out-of-home',
      result: 'decision',
    });
    const timeframe = ohp.sections.find((x) => x.key === 'timeframe')!.fields.map((x) => x.key);
    expect(timeframe).toEqual(expect.arrayContaining(['tfTrialVisit', 'tfReturnHome']));
    expect(ohp.sections.find((x) => x.key === 'dangers')!.fields.length).toBeGreaterThan(36);
  });
});

describe('SDM screening (increment 85)', () => {
  it('IR triggers, AR, risk of harm, SEN, none and the overrides', () => {
    expect(SDM('ir', 24)).toMatchObject({
      matchedRuleIds: ['sdm-ir-24'],
      outputs: [{ pathway: 'ir', responseHours: 24 }],
    });
    expect(SDM('ir', 120).outputs[0]).toMatchObject({ pathway: 'ir', responseHours: 120 });
    expect(SDM('ar', 24).outputs[0]).toMatchObject({ pathway: 'ar', responseHours: 24 });
    expect(SDM('ar', 120, { youngestAge: 0 }).outputs[0]).toMatchObject({ pathway: 'ir', responseHours: 24 });
    expect(SDM('roh', 120).outputs[0]).toMatchObject({ pathway: 'roh', recommendation: 'non-cps' });
    expect(SDM('sen', 48).outputs[0]).toMatchObject({ recommendation: 'non-cps', responseHours: 48 });
    // CJAMS CPS response type: a mandatory or discretionary criterion turns AR into IR, keeping the response time.
    expect(SDM('ar', 120, { pathwayIr: true }).outputs[0]).toMatchObject({
      pathway: 'ir',
      responseHours: 120,
    });
    expect(SDM('ar', 24, { pathwayIr: true }).outputs[0]).toMatchObject({ pathway: 'ir', responseHours: 24 });
    // It does not screen in a report with no maltreatment marked.
    expect(SDM('none', 999, { pathwayIr: true }).outputs[0]).toMatchObject({ recommendation: 'screen-out' });
    expect(SDM('none', 999).outputs[0]).toMatchObject({ recommendation: 'screen-out' });
    expect(SDM('none', 999, { screenInOverride: true }).outputs[0]).toMatchObject({
      recommendation: 'screen-in',
      pathway: 'ir',
    });
    expect(SDM('ir', 24, { screenOutOverride: true }).outputs[0]).toMatchObject({
      recommendation: 'screen-out',
    });
    expect(SDM('ar', 120, { immediate: true }).outputs[0]).toMatchObject({ responseHours: 0, pathway: 'ir' });
  });

  it('every SDM checkbox has an effect row', () => {
    const keys = SDM_FORMS[0].sections
      .flatMap((s) => s.fields)
      .filter((f) => f.type === 'checkbox')
      .map((f) => f.key);
    for (const item of keys) expect(evaluate(SDM_ITEM_EFFECT, { item }).matchedRuleIds[0], item).toBe(item);
  });

  it('increment 144: every derived criterion is a checkbox and every source an answer of the form', () => {
    const fields = SDM_FORMS[0].sections.flatMap((s) => s.fields);
    const checkboxes = new Set(fields.filter((f) => f.type === 'checkbox').map((f) => f.key));
    const answerable = new Set([...checkboxes, ...fields.filter((f) => f.codeTable).map((f) => f.key)]);
    for (const r of SDM_DERIVED.rules) {
      expect(checkboxes.has(String(r.then['criterion'])), r.id).toBe(true);
      const source = String((r.when[0] as { eq: string }).eq);
      // Increment 173: a fact from the record (an Active SEN child) is a source too.
      if (source.startsWith('person.')) continue;
      expect(answerable.has(source.split('=')[0]!), r.id).toBe(true);
    }
    // The video's example: a neglect item and a risk-of-harm item tick neglect and risk of harm.
    const ticked = (source: string) => evaluate(SDM_DERIVED, { source }).outputs.map((o) => o['criterion']);
    expect(ticked('gn-supervision')).toEqual(['rt-neglect']);
    expect(ticked('roh-basic-needs')).toEqual(['rt-risk-of-harm']);
    expect(ticked('roh-sen')).toEqual(['rt-sen']);
    expect(ticked('person.active-sen')).toEqual(['roh-sen']);
    expect(ticked('sa-molestation')).toEqual(['md-sexual-abuse', 'rt-sexual-abuse']);
  });
});

describe('CPS-IR product defaults', () => {
  it.each(PRODUCT_DEFAULTS.workflows.map((w) => [w.key, w] as const))('workflow %s is valid', (_k, def) => {
    expect(validateDefinition(def)).toEqual([]);
  });

  it('every capability a workflow names is granted to some product role', () => {
    const granted = new Set(Object.values(ROLE_GRANTS).flatMap((g) => g.map(([key]) => key)));
    const named = PRODUCT_DEFAULTS.workflows.flatMap((w) =>
      w.transitions.flatMap((t) => [...(t.roles ?? []), ...(t.approval?.approverRoles ?? [])]),
    );
    expect(named.filter((k) => !granted.has(k))).toEqual([]);
  });

  it('screening: immediate criteria force an immediate investigation', () => {
    const r = evaluate(SCREENING_RESPONSE, {
      ...NO_SDM,
      immediate: true,
      fatality: false,
      hasAbuse: false,
      youngestAge: 9,
      onlyRiskOfHarm: false,
    });
    expect(r.outputs[0]).toEqual({ responseHours: 0, pathway: 'ir', recommendation: 'screen-in' });
  });

  it('screening: abuse or a child under 1 means 24 hours, investigative response', () => {
    expect(
      evaluate(SCREENING_RESPONSE, {
        ...NO_SDM,
        immediate: false,
        fatality: false,
        hasAbuse: true,
        youngestAge: 9,
        onlyRiskOfHarm: false,
      }).outputs[0],
    ).toEqual({ responseHours: 24, pathway: 'ir', recommendation: 'screen-in' });
    expect(
      evaluate(SCREENING_RESPONSE, {
        ...NO_SDM,
        immediate: false,
        fatality: false,
        hasAbuse: false,
        youngestAge: 0,
        onlyRiskOfHarm: false,
      }).outputs[0],
    ).toEqual({ responseHours: 24, pathway: 'ir', recommendation: 'screen-in' });
  });

  it('screening: otherwise 5 days, alternative response recommended', () => {
    const r = evaluate(SCREENING_RESPONSE, {
      ...NO_SDM,
      immediate: false,
      fatality: false,
      hasAbuse: false,
      youngestAge: 6,
      onlyRiskOfHarm: false,
    });
    expect(r).toMatchObject({
      tableKey: 'cps-ir.screening-response',
      tableVersion: 4,
      outputs: [{ responseHours: 120, pathway: 'ar', recommendation: 'screen-in' }],
    });
  });

  it('categorises maltreatment types', () => {
    expect(evaluate(MALTREATMENT_CATEGORY, { type: 'sexual-abuse' }).outputs[0]).toEqual({
      category: 'abuse',
    });
    expect(evaluate(MALTREATMENT_CATEGORY, { type: 'medical-neglect' }).outputs[0]).toEqual({
      category: 'neglect',
    });
  });

  it('timer durations and expungement periods follow the prototype', () => {
    expect(evaluate(TIMER_DURATIONS, { timer: 'case-closure' }).outputs[0]).toEqual({ hours: 1440 });
    expect(evaluate(EXPUNGEMENT_PERIOD, { disposition: 'indicated' }).outputs[0]).toEqual({ years: 25 });
    expect(evaluate(EXPUNGEMENT_PERIOD, { disposition: 'ruled-out' }).outputs[0]).toEqual({ years: 2 });
  });

  it('code tables have unique keys', () => {
    const keys = PRODUCT_DEFAULTS.codeTables.map((t) => t.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('each pathway opens an existing case workflow', () => {
    const keys = new Set(PRODUCT_DEFAULTS.workflows.map((w) => w.key));
    for (const pathway of ['ir', 'ar', 'roh']) {
      const out = evaluate(CASE_WORKFLOW, { pathway }).outputs[0];
      expect(keys.has(String(out?.['workflowKey']))).toBe(true);
    }
  });

  it('AR has no finding or appeal, and completes on the AR summary', () => {
    const actions = CPS_AR_ASSESSMENT.transitions.map((t) => t.action);
    expect(actions).not.toContain('assign-appeal');
    const guards = CPS_AR_ASSESSMENT.transitions.find((t) => t.action === 'request-completion')?.guards;
    expect(guards).toContain('summary-recorded');
    expect(guards).not.toContain('findings-recorded');
  });

  it('screening: risk of harm alone is accepted as non-CPS unless a severity rule applies', () => {
    const base = {
      ...NO_SDM,
      immediate: false,
      fatality: false,
      hasAbuse: false,
      youngestAge: 6,
      onlyRiskOfHarm: true,
    };
    expect(evaluate(SCREENING_RESPONSE, base).outputs[0]).toEqual({
      responseHours: 120,
      pathway: 'roh',
      recommendation: 'non-cps',
    });
    expect(
      evaluate(SCREENING_RESPONSE, {
        ...NO_SDM,
        ...base,
        youngestAge: 0,
        onlyRiskOfHarm: false,
      }).outputs[0],
    ).toMatchObject({
      pathway: 'ir',
    });
    expect(
      evaluate(SCREENING_RESPONSE, {
        ...NO_SDM,
        ...base,
        onlyRiskOfHarm: false,
      }).outputs[0],
    ).toMatchObject({
      pathway: 'ar',
    });
  });

  it('risk of harm is refused when any other allegation is present', () => {
    expect(evaluate(PATHWAY_ELIGIBILITY, { pathway: 'roh', onlyRiskOfHarm: false }).outputs[0]).toMatchObject(
      {
        allowed: false,
      },
    );
    expect(evaluate(PATHWAY_ELIGIBILITY, { pathway: 'ir', onlyRiskOfHarm: true }).outputs[0]).toMatchObject({
      allowed: true,
    });
  });

  it('the ROH service case closes on assessments and the closure checklist, with no finding or appeal', () => {
    const guards = CPS_ROH_SERVICE_CASE.transitions.find((t) => t.action === 'request-completion')?.guards;
    expect(guards).toEqual(['assessments-decided', 'summary-recorded']);
    expect(CPS_ROH_SERVICE_CASE.transitions.map((t) => t.action)).not.toContain('assign-appeal');
  });

  it('each intake purpose has a report workflow; information and referral opens no case', () => {
    const keys = new Set(PRODUCT_DEFAULTS.workflows.map((w) => w.key));
    for (const purpose of ['cps', 'information-referral']) {
      expect(keys.has(String(evaluate(REPORT_WORKFLOW, { purpose }).outputs[0]?.['workflowKey']))).toBe(true);
    }
    expect(evaluate(REPORT_WORKFLOW, { purpose: 'information-referral' }).outputs[0]).toMatchObject({
      opensCase: false,
      detailsForm: 'info-referral.details',
    });
    const submit = INFO_REFERRAL_REPORT.transitions.find((t) => t.action === 'submit');
    expect(submit?.guards).not.toContain('has-allegation');
  });

  it('ROA-CPS table keeps the CPS rules without fatality and infant; increment 173: ROA-CPS is not screened', () => {
    const infant = {
      ...NO_SDM,
      immediate: false,
      fatality: false,
      hasAbuse: false,
      youngestAge: 0,
      onlyRiskOfHarm: false,
    };
    expect(evaluate(SCREENING_RESPONSE, infant).outputs[0]).toMatchObject({ pathway: 'ir' });
    expect(evaluate(ROA_SCREENING_RESPONSE, infant).outputs[0]).toMatchObject({ pathway: 'ar' });
    expect(evaluate(ROA_SCREENING_RESPONSE, { ...infant, hasAbuse: true }).outputs[0]).toMatchObject({
      pathway: 'ir',
    });
    // Increment 173 (CJAMS ROA CPS suites): reporter, narrative, history clearance and the ROA tab;
    // no victim, allegation, incident or SDM; no screen out.
    expect(ROA_CPS_REPORT.transitions.find((t) => t.action === 'submit')?.guards).toEqual([
      'narrative-recorded',
      'reporter-recorded',
      'history-clearance-recorded',
      'details-recorded',
      'delay-reason-when-late',
    ]);
    expect(ROA_CPS_REPORT.transitions.map((t) => t.action)).toEqual(['submit', 'screen-in', 'return']);
    expect(evaluate(REPORT_WORKFLOW, { purpose: 'roa-cps' }).outputs[0]).toMatchObject({
      workflowKey: 'roa-cps.report',
      screeningTable: '',
      opensCase: false,
      detailsLabel: 'ROA CPS',
    });
  });
});
