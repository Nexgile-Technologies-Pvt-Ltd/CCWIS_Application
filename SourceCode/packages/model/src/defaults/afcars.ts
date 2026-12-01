import type { DecisionTable } from '@ccwis/engine-rules';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';

/**
 * AFCARS 2020 out-of-home care file (45 CFR 1355.40–1355.47; decisions QA-1 to QA-3 of 9 October
 * 2026; increment 31). The elements themselves are federal law and live in the product; what an
 * agency configures is how its code values map to the federal response options (owned by its AFCARS
 * data lead, QA-3) and the parameters below. Response options are the 1355.44 wording.
 */
const m = (element: string, code: string, value: string, fosterFamilyHome = '') => ({
  id: `${element}:${code}`,
  when: [{ eq: element }, { eq: code }],
  then: { value, fosterFamilyHome },
});

export const AFCARS_MAPPING: DecisionTable = {
  key: 'reporting.afcars-mapping',
  // v9 (increment 67, Q56-1): (e)(8) from the home's kin attribute, not the placement setting.
  // v10 (increment 149): (b)(8) unknown and abandoned (the CJAMS ethnicity list).
  // v11 (increment 176): the 16 further CJAMS circumstances (d)(4) and the hospitalization types.
  // v12 (increment 178): the permanency goal variants (f)(1).
  // v13 (increment 272, ADR-014): (h)(14) from the subsidy agreement type, not the earlier programme.
  version: 13,
  hitPolicy: 'UNIQUE',
  inputs: ['element', 'code'],
  outputs: ['value', 'fosterFamilyHome'],
  rules: [
    // (b)(2) Child's sex: the person record's sex.
    m('b.2', 'f', 'female'),
    m('b.2', 'm', 'male'),
    // (b)(7) Child's race: each category is reported yes or no; unknown and declined are categories.
    m('b.7', 'american-indian-alaska-native', 'American Indian or Alaska Native'),
    m('b.7', 'asian', 'Asian'),
    m('b.7', 'black', 'Black or African American'),
    m('b.7', 'native-hawaiian-pacific-islander', 'Native Hawaiian or Other Pacific Islander'),
    m('b.7', 'white', 'White'),
    m('b.7', 'unable-to-determine', 'Unknown'),
    m('b.7', 'declined', 'Declined'),
    // (b)(8) Child's Hispanic or Latino ethnicity.
    m('b.8', 'hispanic', 'yes'),
    m('b.8', 'not-hispanic', 'no'),
    m('b.8', 'unable-to-determine', 'unknown'),
    m('b.8', 'declined', 'declined'),
    // Increment 149: the CJAMS ethnicity values Unknown and Abandoned.
    m('b.8', 'unknown', 'unknown'),
    m('b.8', 'abandoned', 'abandoned'),
    // (d)(4) Child and family circumstances at removal. Product codes without a single federal
    // circumstance stay unmapped (Q31-2): child-disability and caretaker-unable.
    m('d.4', 'physical-abuse', 'Physical abuse'),
    m('d.4', 'sexual-abuse', 'Sexual abuse'),
    m('d.4', 'psychological-abuse', 'Psychological or emotional abuse'),
    m('d.4', 'neglect', 'Neglect'),
    m('d.4', 'medical-neglect', 'Medical neglect'),
    m('d.4', 'domestic-violence', 'Domestic violence'),
    m('d.4', 'inadequate-housing', 'Inadequate housing'),
    m('d.4', 'parent-alcohol', "Caretaker's alcohol use"),
    m('d.4', 'parent-drug', "Caretaker's drug use"),
    m('d.4', 'prenatal-alcohol', 'Prenatal alcohol exposure'),
    m('d.4', 'prenatal-drug', 'Prenatal drug exposure'),
    m('d.4', 'child-behaviour', 'Child behavior problem'),
    m('d.4', 'parent-incarceration', 'Incarceration of caretaker'),
    m('d.4', 'parent-death', 'Death of caretaker'),
    m('d.4', 'abandonment', 'Abandonment'),
    m('d.4', 'relinquishment', 'Voluntary relinquishment for adoption'),
    m('d.4', 'sex-trafficking', 'Sex trafficking'),
    // v11 (increment 176): the CJAMS circumstances (FD 15 MAP r139-171) the earlier list lacked.
    m('d.4', 'caretaker-impairment-cognitive', "Caretaker's significant impairment-cognitive"),
    m('d.4', 'caretaker-impairment-physical', "Caretaker's significant impairment-physical/emotional"),
    m('d.4', 'child-alcohol', 'Child alcohol use'),
    m('d.4', 'child-drug', 'Child drug use'),
    m('d.4', 'child-requested-placement', 'Child requested placement'),
    m('d.4', 'diagnosed-condition', 'Diagnosed condition'),
    m('d.4', 'failure-to-return', 'Failure to return'),
    m(
      'd.4',
      'family-conflict-sogie',
      "Family conflict related to child's sexual orientation, gender identity, or gender expression",
    ),
    m('d.4', 'homelessness', 'Homelessness'),
    m('d.4', 'inadequate-access-mental-health', 'Inadequate access to mental health services'),
    m('d.4', 'inadequate-access-medical', 'Inadequate access to medical services'),
    m('d.4', 'parental-immigration', 'Parental immigration detainment or deportation'),
    m('d.4', 'public-agency-ive', 'Public agency title IV-E agreement'),
    m('d.4', 'runaway', 'Runaway'),
    m('d.4', 'tribal-ive', 'Tribal title IV-E agreement'),
    m('d.4', 'whereabouts-unknown', 'Whereabouts unknown'),
    // (e)(2)–(e)(4) Placements: foster family home (yes/no) and the home type or other type.
    m('e.setting', 'foster-family-relative', 'Relative foster family home', 'yes'),
    m('e.setting', 'foster-family-non-relative', 'Licensed home', 'yes'),
    m('e.setting', 'pre-adoptive-home', 'Pre-adoptive home', 'yes'),
    m('e.setting', 'group-home-family', 'Group home-family operated', 'no'),
    m('e.setting', 'group-home-staff', 'Group home-staff operated', 'no'),
    m('e.setting', 'residential-facility', 'Child care institution', 'no'),
    m('e.setting', 'qualified-residential', 'Qualified residential treatment program', 'no'),
    m('e.setting', 'supervised-independent-living', 'Supervised independent living', 'no'),
    m('e.setting', 'trial-home-visit', 'Placed at home', 'no'),
    // (e)(7) Marital status of the foster parents, from the provider household (Q38-1; increment 56).
    m('e.7', 'married-couple', 'Married couple'),
    m('e.7', 'unmarried-couple', 'Unmarried couple'),
    m('e.7', 'separated', 'Separated'),
    m('e.7', 'single', 'Single adult'),
    // (e)(8) The child's relationship to the foster parents: the home's kin attribute.
    m('e.8', 'relative', 'Relative'),
    m('e.8', 'non-relative', 'Non-relative'),
    // (e)(10)/(h)(4) tribal membership of a caregiver.
    m('parent.tribal', 'yes', 'yes'),
    m('parent.tribal', 'no', 'no'),
    m('parent.tribal', 'unknown', 'unknown'),
    // Living arrangements outside the placement; respite is not mapped (data lead to decide).
    m('e.other', 'runaway', 'Runaway', 'no'),
    m('e.other', 'hospital', 'Medical or rehabilitative facility', 'no'),
    m('e.other', 'detention', 'Juvenile justice facility', 'no'),
    // v11 (increment 176): the CJAMS hospitalization types; the home types stay unmapped (data lead).
    m('e.other', 'er-medical', 'Medical or rehabilitative facility', 'no'),
    m('e.other', 'inpatient-medical', 'Medical or rehabilitative facility', 'no'),
    m('e.other', 'er-psychiatric', 'Psychiatric hospital', 'no'),
    m('e.other', 'inpatient-psychiatric', 'Psychiatric hospital', 'no'),
    // v2 (increment 33): which court hearing types are periodic reviews (f)(3) or permanency
    // hearings (f)(4), and which contact types are in-person caseworker visits (f)(5) (sec. 422(b)(17)).
    m('f.3', 'review', 'Court review'),
    m('f.4', 'permanency', 'Permanency hearing'),
    m('f.5', 'face-to-face', 'In-person visit'),
    m('f.5', 'home-visit', 'In-person visit'),
    // v3 (increment 34): (d)(3) environment at removal, (e)(5) location, (g)(4) transfer agency.
    m('d.3', 'parent', 'Parent household'),
    m('d.3', 'relative', 'Relative household'),
    m('d.3', 'guardian', 'Legal guardian household'),
    m('d.3', 'relative-guardian', 'Relative legal guardian household'),
    m('d.3', 'justice-facility', 'Justice facility'),
    m('d.3', 'health-facility', 'Medical/mental health facility'),
    m('d.3', 'other', 'Other'),
    m('e.5', 'in-state', 'In-state or in-tribal service area'),
    m('e.5', 'out-of-state', 'Out-of-state or out-of-tribal service area'),
    m('e.5', 'out-of-country', 'Out-of-country'),
    m('g.4', 'state-ive', 'State title IV-E agency'),
    m('g.4', 'tribal-ive', 'Tribal title IV-E agency'),
    m('g.4', 'tribe', 'Indian tribe or tribal agency (non-IV-E)'),
    m('g.4', 'juvenile-justice', 'Juvenile justice agency'),
    m('g.4', 'mental-health', 'Mental health agency'),
    m('g.4', 'other-public', 'Other public agency'),
    m('g.4', 'private', 'Private agency'),
    // v4 (increment 36): (b)(10) condition categories, (b)(11) enrollment, (b)(12) educational level.
    m('b.10', 'intellectual-disability', 'Intellectual disability'),
    m('b.10', 'autism', 'Autism spectrum disorder'),
    m('b.10', 'visual', 'Visual impairment and blindness'),
    m('b.10', 'hearing', 'Hearing impairment and deafness'),
    m('b.10', 'orthopedic', 'Orthopedic impairment or other physical condition'),
    m('b.10', 'mental-emotional', 'Mental/emotional disorders'),
    m('b.10', 'adhd', 'Attention deficit hyperactivity disorder'),
    m('b.10', 'serious-mental', 'Serious mental disorders'),
    m('b.10', 'developmental-delay', 'Developmental delay'),
    m('b.10', 'developmental-disability', 'Developmental disability'),
    m('b.10', 'other', 'Other diagnosed condition'),
    m('b.11', 'elementary', 'Elementary'),
    m('b.11', 'secondary', 'Secondary'),
    m('b.11', 'post-secondary', 'Post-secondary education or training'),
    m('b.11', 'college', 'College'),
    m('b.11', 'not-school-age', 'Not school-age'),
    m('b.11', 'not-enrolled', 'Not enrolled'),
    m('b.12', 'not-school-age', 'Not school-age'),
    m('b.12', 'grade-k', 'Kindergarten'),
    m('b.12', 'grade-1', '1'),
    m('b.12', 'grade-2', '2'),
    m('b.12', 'grade-3', '3'),
    m('b.12', 'grade-4', '4'),
    m('b.12', 'grade-5', '5'),
    m('b.12', 'grade-6', '6'),
    m('b.12', 'grade-7', '7'),
    m('b.12', 'grade-8', '8'),
    m('b.12', 'grade-9', '9'),
    m('b.12', 'grade-10', '10'),
    m('b.12', 'grade-11', '11'),
    m('b.12', 'grade-12', '12'),
    m('b.12', 'ged', 'GED or other high school equivalent'),
    m('b.12', 'post-secondary', 'Post-secondary education or training'),
    m('b.12', 'college', 'College'),
    // v5 (increment 37): (c)(5) how each parent's rights ended (Court code table tpr-status).
    m('c.5', 'relinquished', 'Voluntary'),
    m('c.5', 'terminated', 'Involuntary'),
    m('c.5', 'deceased-parent', 'Not applicable'),
    // v6 (increment 38): (h) exit to adoption or guardianship.
    m('h.1', 'married-couple', 'Married couple'),
    m('h.1', 'married-individual', 'Married but individually adopting or obtaining guardianship'),
    m('h.1', 'separated', 'Separated'),
    m('h.1', 'unmarried-couple', 'Unmarried couple'),
    m('h.1', 'single', 'Single adult'),
    m('h.2', 'relative', 'Relative(s)'),
    m('h.2', 'kin', 'Kin'),
    m('h.2', 'non-relative', 'Non-relative(s)'),
    m('h.2', 'foster-parent', 'Foster parent(s)'),
    m('h.13', 'intra', 'Intrajurisdictional adoption or guardianship'),
    m('h.13', 'inter', 'Interjurisdictional adoption or guardianship'),
    m('h.13', 'intercountry', 'Intercountry adoption or guardianship'),
    // (h)(14): the subsidy agreement type (code table `subsidy-agreement-type`, increment 271) says
    // whether the agreement is title IV-E or state/tribal (increment 272, ADR-014).
    m('h.14', 'title-iv-e-adoption', 'Title IV-E adoption assistance agreement'),
    m('h.14', 'state-adoption', 'State/tribal adoption assistance agreement'),
    m(
      'h.14',
      'title-iv-e-adoption-non-recurring-only',
      'Adoption-title IV-E agreement non-recurring expenses only',
    ),
    m('h.14', 'title-iv-e-adoption-medicaid-only', 'Adoption-title IV-E agreement Medicaid only'),
    m('h.14', 'title-iv-e-guardianship', 'Title IV-E guardianship assistance agreement'),
    m('h.14', 'state-guardianship', 'State/tribal guardianship assistance agreement'),
    // (f)(1) Permanency plan.
    m('f.1', 'reunification', 'Reunify with parent(s) or legal guardian(s)'),
    m('f.1', 'relative', 'Live with other relatives'),
    m('f.1', 'adoption', 'Adoption'),
    m('f.1', 'guardianship', 'Guardianship'),
    m('f.1', 'appla', 'Planned permanent living arrangement'),
    m('f.1', 'adoption-relative', 'Adoption'),
    m('f.1', 'adoption-non-relative', 'Adoption'),
    m('f.1', 'guardianship-relative', 'Guardianship'),
    m('f.1', 'guardianship-non-relative', 'Guardianship'),
    // (g)(3) Exit reason.
    m('g.3', 'reunification', 'Reunify with parent(s)/legal guardian(s)'),
    m('g.3', 'relative', 'Live with other relatives'),
    m('g.3', 'adoption', 'Adoption'),
    m('g.3', 'guardianship', 'Guardianship'),
    m('g.3', 'emancipation', 'Emancipation'),
    m('g.3', 'transfer', 'Transfer to another agency'),
    m('g.3', 'runaway', 'Runaway or whereabouts unknown'),
    m('g.3', 'death', 'Death of child'),
  ],
};

export const AFCARS_PARAMETERS: DecisionTable = {
  key: 'reporting.afcars-parameters',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [
    // 1355.42(a): in out-of-home care for more than this many hours.
    { id: 'population', when: [{ eq: 'population-hours' }], then: { value: 24 } },
    // 1355.46(d)(1): no more than this percentage of errors per element.
    { id: 'threshold', when: [{ eq: 'error-threshold-percent' }], then: { value: 10 } },
    // 1355.46(b)(5): a removal or exit entered more than this many days after it happened is tardy.
    { id: 'tardy', when: [{ eq: 'tardy-days' }], then: { value: 30 } },
    // 1355.43(a): the file is due this many days after the period ends.
    { id: 'due', when: [{ eq: 'due-days' }], then: { value: 45 } },
  ],
};

/** QA-2: the data lead generates and sends the file; the configured approver releases it. */
export const AFCARS_RUN: WorkflowDefinition = {
  key: 'reporting.afcars-run',
  version: 1,
  initial: 'generated',
  states: [
    { key: 'generated', label: 'Generated' },
    { key: 'submitted', label: 'Waiting for approval' },
    { key: 'returned', label: 'Returned' },
    { key: 'approved', label: 'Approved for transmission' },
    { key: 'superseded', label: 'Replaced by a newer run', terminal: true },
  ],
  transitions: [
    { action: 'submit', from: ['generated', 'returned'], to: 'submitted', roles: ['reporting.afcars.use'] },
    {
      action: 'approve',
      from: ['submitted'],
      to: 'approved',
      approval: { approverRoles: ['reporting.afcars.approve'] },
    },
    { action: 'return', from: ['submitted'], to: 'returned', roles: ['reporting.afcars.approve'] },
    {
      action: 'supersede',
      from: ['generated', 'returned', 'approved'],
      to: 'superseded',
      roles: ['reporting.afcars.use'],
    },
  ],
};

/**
 * The agency's codes in the AFCARS file (Technical Bulletin 21; increment 57): E1, the 2-digit state
 * FIPS code (or a tribe's 3-digit EPA code), and E3, the 5-digit state and county FIPS code (the state
 * code plus 999 when unknown). Empty by default: each agency sets its own before exporting.
 */
export const AFCARS_AGENCY: DecisionTable = {
  key: 'reporting.afcars-agency',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [
    { id: 'agency-code', when: [{ eq: 'agency-code' }], then: { value: '' } },
    { id: 'local-agency', when: [{ eq: 'local-agency' }], then: { value: '' } },
  ],
};

export const AFCARS_RULES = [AFCARS_MAPPING, AFCARS_PARAMETERS, AFCARS_AGENCY] as const;
export const AFCARS_WORKFLOWS = [AFCARS_RUN] as const;
