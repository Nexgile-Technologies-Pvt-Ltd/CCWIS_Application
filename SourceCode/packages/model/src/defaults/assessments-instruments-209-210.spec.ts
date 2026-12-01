import {
  definitionProblems,
  deriveFacts,
  type FieldDefinition,
  type FormDefinition,
  type FormResponse,
  isVisible,
  validateResponse,
} from '@ccwis/engine-forms';
import { evaluate } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { ASSESSMENT_CATALOGUE, registeredFormKey } from './assessments-cjams.js';
import {
  ACCEPT_ASSIGNMENT,
  FACILITATED_MEETING_REFERRAL,
  HOME_HEALTH_FOLLOW_UP,
  HOME_HEALTH_REPORT,
  MEETING_REFERRAL_FOLLOW_UP,
  PLACEMENT_NOTICE,
  PLACEMENT_NOTICE_FOLLOW_UP,
  PLACEMENT_REQUEST,
} from './assessments-instruments-209-210.js';
import { SANITATION_ITEMS } from './assessments-home-health.js';
import { REQUIRED_DOCUMENTS } from './assessments-placement-request-steps.js';
import { PRODUCT_DEFAULTS } from './index.js';

const FORMS = [FACILITATED_MEETING_REFERRAL, PLACEMENT_REQUEST, HOME_HEALTH_REPORT, PLACEMENT_NOTICE];
const codes = new Map(PRODUCT_DEFAULTS.codeTables.map((t) => [t.key, t.values.map((v) => v.key)]));
const people = new Map([
  ['case.persons', ['SYN-P1', 'SYN-P2']],
  ['case.children', ['SYN-P2']],
]);
const options = (t: string) => people.get(t) ?? codes.get(t) ?? [];
const fields = (def: FormDefinition) => def.sections.flatMap((s) => s.fields);
const field = (def: FormDefinition, key: string) => fields(def).find((f) => f.key === key)!;
const PNG = 'data:image/png;base64,iVBORw0KGgo=';

function value(f: FieldDefinition): FormResponse[string] {
  if (f.optionsFrom) return options(f.optionsFrom)[0] ?? null;
  if (f.codeTable)
    return f.type === 'multiselect' ? [options(f.codeTable)[0]!] : (options(f.codeTable)[0] ?? null);
  if (f.type === 'date') return '2026-11-04';
  if (f.type === 'datetime') return '2026-11-04T10:00';
  if (f.type === 'signature') return PNG;
  // Video 9: a required box (or one required while another is ticked) is ticked.
  if (f.type === 'checkbox') return !!(f.required || f.requiredWhen);
  if (f.type === 'number') return 1;
  return 'SYN answer';
}
const filled = (list: readonly FieldDefinition[]): Record<string, FormResponse[string]> =>
  Object.fromEntries(
    list
      .filter(
        (f) => !['guidance', 'decision', 'grid', 'checklist'].includes(f.type) && !f.readOnly && !f.fillFrom,
      )
      .map((f) => [f.key, value(f)]),
  );
/** A complete synthetic response: every answer, one row per grid that needs one. */
function synthetic(def: FormDefinition): Record<string, FormResponse[string]> {
  const out: Record<string, FormResponse[string]> = {};
  for (const s of def.sections) {
    Object.assign(out, filled(s.fields));
    for (const g of s.fields.filter((f) => f.type === 'grid' && f.minRows))
      out[g.key] = [filled(g.columns ?? [])] as never;
  }
  return out;
}

const facts = (def: FormDefinition, r: FormResponse) => deriveFacts(def, r);
const catalogue = (template: string) => evaluate(ASSESSMENT_CATALOGUE, { template }).outputs[0]!;

describe('increments 209-210: the placement instruments', () => {
  it('are sound forms with unique keys, every option list shipped, and registered for their templates', () => {
    for (const def of FORMS) {
      expect(definitionProblems(def), def.key).toEqual([]);
      const keys = fields(def).map((f) => f.key);
      expect(new Set(keys).size, def.key).toBe(keys.length);
      for (const f of fields(def).flatMap((x) => [x, ...(x.columns ?? [])]))
        if (f.codeTable) expect(codes.has(f.codeTable), `${def.key} ${f.codeTable}`).toBe(true);
      expect(validateResponse(def, synthetic(def), options), def.key).toEqual([]);
    }
    expect(registeredFormKey('facilitated-meeting-referral')).toBe('assessment.meeting-referral');
    expect(registeredFormKey('placement-request-attachment-a')).toBe('assessment.placement-request');
    expect(registeredFormKey('home-health-report')).toBe('assessment.home-health');
    expect(registeredFormKey('placement-entry-exit-notification')).toBe('assessment.placement-notice');
    expect(catalogue('home-health-report')['form']).toBe('assessment.home-health');
    const formKeys = PRODUCT_DEFAULTS.forms.map((f) => f.key);
    for (const def of FORMS) expect(formKeys, def.key).toContain(def.key);
  });

  it('the meeting referral and the placement request are steppers; the request has 7 steps', () => {
    expect(FACILITATED_MEETING_REFERRAL.stepper).toBe(true);
    expect(FACILITATED_MEETING_REFERRAL.sections.map((s) => s.label)).toEqual([
      'Family and Youth Information',
      'Family Access / Meeting Needs',
      'Approvals / Signatures',
    ]);
    expect(PLACEMENT_REQUEST.stepper).toBe(true);
    expect(PLACEMENT_REQUEST.sections).toHaveLength(7);
    expect(PLACEMENT_REQUEST.sections.every((s) => s.icon)).toBe(true);
  });

  it('Placement Change/Stability or QRTP shows the alert and decides the Placement Request follow-up', () => {
    const def = FACILITATED_MEETING_REFERRAL;
    const alert = field(def, 'placementRequestAlert');
    expect(alert.text).toBe('The Worker must complete Placement Request if Applicable.');
    const base = synthetic(def);
    expect(isVisible(alert, base)).toBe(false);
    const ftdm = { ...base, mtFtdm: true, kdPlacementChange: true };
    expect(isVisible(alert, ftdm)).toBe(true);
    expect(isVisible(alert, { ...base, mtQrtp: true })).toBe(true);
    const out = (r: FormResponse) =>
      evaluate(MEETING_REFERRAL_FOLLOW_UP, facts(def, r)).outputs[0]!['followUp'];
    expect(out(ftdm)).toBe('placement-request');
    expect(out({ ...base, mtQrtp: true })).toBe('placement-request');
    expect(out(base)).toBe('none');
    expect(field(def, 'kdPlacementChange').visibleWhen).toEqual({ field: 'mtFtdm', equals: true });
  });

  it('the accept assignment offers a meeting facilitator for the referral only', () => {
    const r = (template: string) => evaluate(ACCEPT_ASSIGNMENT, { template }).outputs[0];
    expect(r('facilitated-meeting-referral')).toEqual({ responsibility: 'meeting-facilitator' });
    expect(r('home-health-report')).toBeUndefined();
    expect(codes.get('assignment-responsibility')).toContain('meeting-facilitator');
  });

  it('placement request: the persons confirmation, document statuses and the medications from the profile', () => {
    const def = PLACEMENT_REQUEST;
    const base = synthetic(def);
    const errs = (r: FormResponse) => validateResponse(def, r, options).map((e) => e.field);
    expect(base['personsVerified']).toBe('confirmed');
    expect(errs({ ...base, personsVerified: null })).toContain('personsVerified');
    expect(REQUIRED_DOCUMENTS).toHaveLength(11);
    expect(errs({ ...base, docCans: true, docCansStatus: null })).toContain('docCansStatus');
    expect(field(def, 'docSchoolStatus').codeTable).toBe('school-record-status');
    expect(codes.get('placement-document-status')).toEqual(['completed', 'pending', 'not-applicable']);
    expect(field(def, 'medications').prefillRows).toBe('medications');
    expect(field(def, 'ftdmDetermination')).toMatchObject({
      required: true,
      codeTable: 'ftdm-determination',
    });
    expect(errs({ ...base, ftdmSignedAt: null })).toContain('ftdmSignedAt');
    expect(errs({ ...base, legalGang: true, legal: [{ source: 'legalGang', charges: 'SYN' }] })).toEqual([]);
  });

  it('home health: 21 sanitation items, the inventory result and a reassessment due in N days', () => {
    const def = HOME_HEALTH_REPORT;
    expect(SANITATION_ITEMS).toHaveLength(21);
    expect(codes.get('home-inventory-result')).toHaveLength(3);
    const base = synthetic(def);
    expect(validateResponse(def, { ...base, inventoryResult: null }, options).map((e) => e.field)).toContain(
      'inventoryResult',
    );
    const out = (r: FormResponse) => evaluate(HOME_HEALTH_FOLLOW_UP, facts(def, r)).outputs[0]!;
    expect(out({ ...base, reassessDays: 30 })).toEqual({
      followUp: 'home-health-reassessment',
      dueDaysAnswer: 'reassessDays',
    });
    expect(out({ ...base, reassessDays: null })['followUp']).toBe('none');
    expect(codes.get('assessment-follow-up')).toContain('home-health-reassessment');
  });

  it('placement notice: entry or exit date by type; an entry decides the out-of-home safety follow-up', () => {
    const def = PLACEMENT_NOTICE;
    const base = { ...synthetic(def), entryType: 'entry' };
    const errs = (r: FormResponse) => validateResponse(def, r, options).map((e) => e.field);
    expect(errs({ ...base, entryAt: null })).toContain('entryAt');
    expect(errs({ ...base, entryType: 'exit', exitAt: null })).toContain('exitAt');
    const out = (r: FormResponse) =>
      evaluate(PLACEMENT_NOTICE_FOLLOW_UP, facts(def, r)).outputs[0]!['followUp'];
    expect(out(base)).toBe('out-of-home-safety-assessment');
    expect(out({ ...base, entryType: 'exit' })).toBe('none');
    expect(isVisible(field(def, 'entrySignature'), base)).toBe(true);
    expect(isVisible(field(def, 'exitSignature'), base)).toBe(false);
  });

  it('ships the release 2026.11-increment-210', () => {
    expect(PRODUCT_DEFAULTS.release).toMatch(/^2026\.11-increment-\d+/); // a later release replaces it
  });
});
