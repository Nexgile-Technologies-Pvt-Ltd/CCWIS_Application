import {
  decisionField,
  definitionProblems,
  type FormDefinition,
  type FormResponse,
  formFields,
  liveDecision,
  missingRequired,
  scoreForm,
  subjectIds,
  validateResponse,
} from '@ccwis/engine-forms';
import { evaluate } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { ASSESSMENT_CATALOGUE, registeredFormKey } from './assessments-cjams.js';
import { BEST_INTEREST, BID_FOLLOW_UP, BID_REMAIN_ITEMS } from './assessments-education.js';
import { TRANSPORTATION_PLAN } from './assessments-education-transport.js';
import { SILA_APPLICATION } from './assessments-transition-sila.js';
import {
  LIFE_SKILLS,
  LIFE_SKILLS_DOMAINS,
  LIFE_SKILLS_LEVEL,
  LIFE_SKILLS_POINTS,
  lifeSkillsItems,
  YOUTH_AGES,
} from './assessments-transition.js';
import { PRODUCT_DEFAULTS } from './index.js';

const codes = new Map(PRODUCT_DEFAULTS.codeTables.map((t) => [t.key, t.values.map((v) => v.key)]));
const people: Record<string, string[]> = {
  'case.persons': ['SYN-P1', 'SYN-P2'],
  'case.children': ['SYN-P2'],
};
const options = (t: string) => people[t] ?? codes.get(t) ?? [];
const cat = (template: string) => evaluate(ASSESSMENT_CATALOGUE, { template }).outputs[0]!;
const FORMS = [BEST_INTEREST, TRANSPORTATION_PLAN, LIFE_SKILLS, SILA_APPLICATION];
const SIGNATURE = 'data:image/png;base64,iVBORw0KGgo=';

/** Synthetic complete answer sets (SYN people, no real data). */
export const BID_ANSWERS: FormResponse = {
  students: [{ person: 'SYN-P2', stateStudentId: 'SYN-SSID-1', previousSchool: 'SYN Elementary' }],
  meetingOn: '2026-10-30',
  [BID_REMAIN_ITEMS[0]!]: true,
  documentList: [{ source: 'report-cards', received: true }],
  parentName: 'SYN Parent',
  parentRelationship: 'parent',
  participantRows: [
    { first: 'SYN', last: 'Liaison', relationship: 'lea-representative', email: 'syn@example.test' },
  ],
  determination: 'remain',
  originSchool: 'SYN Middle School',
  caseworkerSignature: SIGNATURE,
  caseworkerSignedOn: '2026-10-30',
};
export const TRANSPORT_ANSWERS: FormResponse = {
  students: [{ person: 'SYN-P2', schoolId: 'SYN-SCH-1' }],
  agency: 'SYN Agency',
  efforts: ['existing-routes'],
  leaDetermination: 'modifiable',
  determinationModification: 'An added stop on the SYN route',
  transportationOption: 'The SYN route bus',
  implementOn: '2026-11-06',
  signers: [{ printedName: 'SYN Signer', title: 'Liaison', signedOn: '2026-11-02' }],
  recipientEmail: 'syn@example.test',
};
export const LIFE_SKILLS_ANSWERS: FormResponse = {
  youthRow: [{ person: 'SYN-P1' }],
  assessedOn: '2026-11-01',
  ...Object.fromEntries(
    LIFE_SKILLS_DOMAINS.flatMap((d) => lifeSkillsItems(d.key).map((k, i) => [k, (i % 5) + 1])),
  ),
};
export const SILA_ANSWERS: FormResponse = {
  applicantRow: [{ person: 'SYN-P1' }],
  cellPhone: '555-010-0000',
  email: 'syn@example.test',
  ilAssessmentDone: 'yes',
  lifeSkillsTrainingDone: 'no',
  educationStatus: 'full-time',
  degree: 'other',
  degreeOther: 'SYN certificate',
  employmentStatus: 'part-time',
  hoursPerWeek: 20,
  arrangement: ['college-dorm', 'other'],
  arrangementOther: 'SYN shared house',
  contribution: ['work', 'grants'],
  bankAccount: 'yes',
  accountTypes: ['checking'],
  outstandingBills: 'not-sure',
};

const resolvedScoring = (def: FormDefinition): FormDefinition => ({
  ...def,
  scoring: { ...def.scoring!, resolved: { points: LIFE_SKILLS_POINTS, level: LIFE_SKILLS_LEVEL } },
});

describe('increments 207 and 208: education and transition instruments', () => {
  it('every form is a sound stepper form ending in its approval step, registered for its template', () => {
    for (const f of FORMS) {
      expect(definitionProblems(f), f.key).toEqual([]);
      expect(f.stepper).toBe(true);
      expect(f.sections.at(-1)).toMatchObject({ key: 'approval', approval: true });
      const keys = formFields(f).map((x) => x.key);
      expect(new Set(keys).size, f.key).toBe(keys.length);
    }
    expect(registeredFormKey('bid-educational-placement')).toBe(BEST_INTEREST.key);
    expect(registeredFormKey('transportation-plan-school-of-origin')).toBe(TRANSPORTATION_PLAN.key);
    expect(registeredFormKey('life-skills')).toBe(LIFE_SKILLS.key);
    expect(registeredFormKey('sila')).toBe(SILA_APPLICATION.key);
    const shipped = PRODUCT_DEFAULTS.forms.filter((f) => FORMS.some((x) => x.key === f.key));
    expect(shipped.map((f) => `${f.key}@${f.version}`).sort()).toEqual([
      'assessment.bid-educational-placement@3',
      'assessment.life-skills@1',
      'assessment.sila@3',
      'assessment.transportation-plan-school-of-origin@3',
    ]);
    expect(PRODUCT_DEFAULTS.release).toMatch(/^2026\.11-increment-\d+/); // a later release replaces it
  });

  it('a full synthetic answer set validates; an empty one names what is missing', () => {
    const sets: [FormDefinition, FormResponse][] = [
      [BEST_INTEREST, BID_ANSWERS],
      [TRANSPORTATION_PLAN, TRANSPORT_ANSWERS],
      [LIFE_SKILLS, LIFE_SKILLS_ANSWERS],
      [SILA_APPLICATION, SILA_ANSWERS],
    ];
    for (const [def, answers] of sets) expect(validateResponse(def, answers, options), def.key).toEqual([]);
    expect(missingRequired(BEST_INTEREST, {}, options).map((m) => m.message)).toEqual([
      "Please select Student's Name",
      'Please select the Best Interests Determination',
    ]);
    const remain = missingRequired(BEST_INTEREST, { ...BID_ANSWERS, originSchool: '' }, options);
    expect(remain.map((m) => m.message)).toEqual(['Please enter the School name']);
    expect(subjectIds(BEST_INTEREST, BID_ANSWERS)).toEqual(['SYN-P2']);
    const transport = missingRequired(
      TRANSPORTATION_PLAN,
      { ...TRANSPORT_ANSWERS, determinationModification: '' },
      options,
    );
    expect(transport.map((m) => m.field)).toEqual(['determinationModification']);
  });

  it('catalogue: life skills is new (transition, out-of-home); the application keeps its key with a generic label', () => {
    expect(cat('life-skills')).toMatchObject({
      form: 'assessment.life-skills',
      group: 'transition',
      programAreas: 'out-of-home',
      enabled: true,
      noApproval: false,
    });
    expect(cat('sila')).toMatchObject({ form: 'assessment.sila', group: 'transition' });
    expect(cat('bid-educational-placement')).toMatchObject({ programAreas: 'out-of-home' });
    const inHome = PRODUCT_DEFAULTS.codeTables.find((t) => t.key === 'inhome-assessment-type')!.values;
    expect(inHome.find((v) => v.key === 'sila')?.label).toBe(
      'Supervised Independent Living Arrangement Application',
    );
    expect(inHome.find((v) => v.key === 'life-skills')?.label).toBe('Life Skills Assessment');
    expect(evaluate(YOUTH_AGES, { template: 'life-skills' }).outputs[0]).toEqual({
      minAge: 14,
      maxAge: null,
    });
    expect(evaluate(YOUTH_AGES, { template: 'sila' }).outputs[0]).toEqual({ minAge: 16, maxAge: 21 });
  });

  it('best interest: one outcome only; "remain" suggests the transportation plan', () => {
    const outcome = BEST_INTEREST.sections.flatMap((s) => s.fields).find((f) => f.key === 'determination')!;
    expect(outcome).toMatchObject({ type: 'radio', codeTable: 'bid-outcome', required: true });
    // The outcome keys are the Education record's best-interest-determination keys.
    expect(codes.get('bid-outcome')!.sort()).toEqual(codes.get('best-interest-determination')!.sort());
    const def = {
      ...BEST_INTEREST,
      sections: BEST_INTEREST.sections.map((s) => ({
        ...s,
        fields: s.fields.map((f) =>
          f.type === 'decision' && f.decision
            ? { ...f, decision: { ...f.decision, resolved: BID_FOLLOW_UP } }
            : f,
        ),
      })),
    };
    const field = decisionField(def)!;
    expect(liveDecision(def, field, BID_ANSWERS)).toBe('transportation-plan-school-of-origin');
    expect(liveDecision(def, field, { ...BID_ANSWERS, determination: 'transfer' })).toBe('none');
    expect(codes.get('assessment-follow-up')).toContain('transportation-plan-school-of-origin');
    const checklist = BEST_INTEREST.sections.find((s) => s.key === 'checklist')!;
    expect(checklist.fields.filter((f) => f.type === 'checkbox')).toHaveLength(14);
  });

  it('life skills: 50 required 5-point items, the per-domain message and the per-domain average', () => {
    expect(LIFE_SKILLS_DOMAINS.map((d) => d.items.length)).toEqual([17, 16, 17]);
    const items = LIFE_SKILLS.sections.flatMap((s) => s.fields).filter((f) => f.type === 'rating');
    expect(items).toHaveLength(50);
    for (const f of items) {
      expect(f.required).toBe(true);
      expect(f.scale?.anchors.map((a) => a.label)).toEqual([
        'No',
        'Mostly No',
        'Somewhat',
        'Mostly Yes',
        'Yes',
      ]);
    }
    const missing = missingRequired(LIFE_SKILLS, { ...LIFE_SKILLS_ANSWERS, selfCare3: undefined }, options);
    expect(missing.map((m) => m.message)).toEqual([
      'Are the following statements like me in Self Care is required',
    ]);
    const s = scoreForm(resolvedScoring(LIFE_SKILLS), {
      dailyLiving1: 5,
      dailyLiving2: 4,
      selfCare1: 1,
    });
    expect(s?.totals).toEqual({ dailyLiving: 4.5, selfCare: 1, relationships: 0 });
    expect(s?.level).toBe('');
  });

  it('the application: employment hours and the "other" texts show only when they apply', () => {
    const fields = SILA_APPLICATION.sections.flatMap((s) => s.fields);
    expect(fields.find((f) => f.key === 'hoursPerWeek')?.visibleWhen).toEqual({
      field: 'employmentStatus',
      in: ['part-time', 'full-time'],
    });
    expect(validateResponse(SILA_APPLICATION, { ...SILA_ANSWERS, hoursPerWeek: 200 }, options)).toHaveLength(
      1,
    );
    expect(SILA_APPLICATION.sections[0]!.fields[0]).toMatchObject({ type: 'guidance' });
  });
});
