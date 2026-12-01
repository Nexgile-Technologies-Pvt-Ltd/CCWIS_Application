/**
 * AFCARS 2020 XML response codes (Children's Bureau Technical Bulletin 21 v2.1, Appendix C; increment
 * 57). The derived record holds the 1355.44 response options as words; the file carries these codes.
 * CORE: federal, the same for every agency.
 */
export const YES_NO: Record<string, string> = { no: '0', yes: '1' };
export const YES_NO_UNKNOWN: Record<string, string> = { no: '0', yes: '1', unknown: '9' };
export const SEX: Record<string, string> = { male: '1', female: '2' };
export const HISPANIC: Record<string, string> = {
  no: '0',
  yes: '1',
  abandoned: '7',
  declined: '8',
  unknown: '9',
};
export const RACE_TAGS: [string, string][] = [
  ['American Indian or Alaska Native', 'american_indian_alaska_native'],
  ['Asian', 'asian'],
  ['Black or African American', 'black'],
  ['Native Hawaiian or Other Pacific Islander', 'native_hawaiian_pacific_islander'],
  ['White', 'white'],
  ['Unknown', 'unknown'],
];
export const HEALTH_STATUS: Record<string, string> = {
  'No exam or assessment conducted': '0',
  'Child has a diagnosed condition': '1',
  'Exam or assessment conducted and none of the conditions apply': '2',
  'Exam or assessment conducted but results not received': '3',
};
export const CONDITION_TAGS: [string, string][] = [
  ['Intellectual disability', 'E24_health_intellectual_disability'],
  ['Autism spectrum disorder', 'E25_health_autism_spectrum_disorder'],
  ['Visual impairment and blindness', 'E26_health_visual_impairment'],
  ['Hearing impairment and deafness', 'E27_health_hearing_impairment'],
  ['Orthopedic impairment or other physical condition', 'E28_health_orthopedic_impairment'],
  ['Mental/emotional disorders', 'E29_health_mental_disorder'],
  ['Attention deficit hyperactivity disorder', 'E30_health_adhd_add'],
  ['Serious mental disorders', 'E31_health_serious_mental_disorder'],
  ['Developmental delay', 'E32_health_developmental_delay'],
  ['Developmental disability', 'E33_health_developmental_disability'],
  ['Other diagnosed condition', 'E34_health_other_condition'],
];
export const CONDITION: Record<string, string> = {
  'Does not apply': '0',
  'Existing condition': '1',
  'Previous condition': '2',
};
export const ENROLLMENT: Record<string, string> = {
  'Not enrolled': '0',
  'Not school-age': '1',
  Elementary: '2',
  Secondary: '3',
  'Post-secondary education or training': '4',
  College: '5',
};
export const EDUCATION_LEVEL: Record<string, string> = {
  Kindergarten: '0',
  ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [String(i + 1), String(i + 1)])),
  'GED or other high school equivalent': '13',
  'Post-secondary education or training': '14',
  College: '15',
  'Not school-age': '16',
};
export const PLACED_TOGETHER: Record<string, string> = { no: '0', yes: '1', 'not applicable': '9' };
export const PRIOR: Record<string, string> = { no: '0', yes: '1', abandoned: '7' };
export const TPR: Record<string, string> = { 'Not applicable': '0', Voluntary: '1', Involuntary: '2' };
export const ENVIRONMENT: Record<string, string> = {
  'Parent household': '1',
  'Relative household': '2',
  'Legal guardian household': '3',
  'Relative legal guardian household': '4',
  'Justice facility': '5',
  'Medical/mental health facility': '6',
  Other: '7',
};
/** (d)(4) circumstances, in file order, with the derived option that sets each. */
export const CIRCUMSTANCE_TAGS: [string, string | null][] = [
  ['E72_runaway', null],
  ['E73_whereabouts_unknown', 'Whereabouts unknown'],
  ['E74_physical_abuse', 'Physical abuse'],
  ['E75_sexual_abuse', 'Sexual abuse'],
  ['E76_psychological_abuse', 'Psychological or emotional abuse'],
  ['E77_neglect', 'Neglect'],
  ['E78_medical_neglect', 'Medical neglect'],
  ['E79_domestic_violence', 'Domestic violence'],
  ['E80_abandonment', 'Abandonment'],
  ['E81_failure_to_return', 'Failure to return'],
  ['E82_caretaker_alcohol_use', "Caretaker's alcohol use"],
  ['E83_caretaker_drug_use', "Caretaker's drug use"],
  ['E84_child_alcohol_use', 'Child alcohol use'],
  ['E85_child_drug_use', 'Child drug use'],
  ['E86_prenatal_alcohol_exposure', 'Prenatal alcohol exposure'],
  ['E87_prenatal_drug_exposure', 'Prenatal drug exposure'],
  ['E88_diagnosed_condition', 'Diagnosed condition'],
  ['E89_inadequate_access_to_mental_health', 'Inadequate access to mental health services'],
  ['E90_inadequate_access_to_medical_service', 'Inadequate access to medical services'],
  ['E91_child_behavior_problem', 'Child behavior problem'],
  ['E92_death_of_caretaker', 'Death of caretaker'],
  ['E93_incarceration_of_caretaker', 'Incarceration of caretaker'],
  ['E94_caretaker_impairment_physical_emotional', "Caretaker's significant impairment-physical/emotional"],
  ['E95_caretaker_impairment_cognitive', "Caretaker's significant impairment-cognitive"],
  ['E96_inadequate_housing', 'Inadequate housing'],
  ['E97_voluntary_adoption', 'Voluntary relinquishment for adoption'],
  ['E98_child_requested_placement', 'Child requested placement'],
  ['E99_sex_trafficking', 'Sex trafficking'],
  ['E100_parental_immigration_detainment_deportation', 'Parental immigration detainment or deportation'],
  [
    'E101_family_conflict_gender_orientation',
    "Family conflict related to child's sexual orientation, gender identity, or gender expression",
  ],
  ['E102_educational_neglect', 'Educational neglect'],
  ['E103_public_agency_title_iv_agreement', 'Public agency title IV-E agreement'],
  ['E104_tribal_agreement', 'Tribal title IV-E agreement'],
  ['E105_homelessness', 'Homelessness'],
];
/** (e)(3) foster family home types (E114–E119), by the derived option. */
export const HOME_TYPE_TAGS: [string, string][] = [
  ['E114_licensed_home', 'Licensed home'],
  ['E115_therapeutic_home', 'Therapeutic foster family home'],
  ['E116_shelter_care_home', 'Shelter care foster family home'],
  ['E117_relative_foster_family', 'Relative foster family home'],
  ['E118_pre_adopt_home', 'Pre-adoptive home'],
  ['E119_kin_foster_family', 'Kin foster family home'],
];
export const OTHER_ARRANGEMENT: Record<string, string> = {
  'Group home-family operated': '1',
  'Group home-staff operated': '2',
  'Group home-shelter care': '3',
  'Residential treatment center': '4',
  'Qualified residential treatment program': '5',
  'Child care institution': '6',
  'Child care institution-shelter care': '7',
  'Supervised independent living': '8',
  'Juvenile justice facility': '9',
  'Medical or rehabilitative facility': '10',
  'Psychiatric hospital': '11',
  Runaway: '12',
  'Whereabouts unknown': '13',
  'Placed at home': '14',
};
export const LOCATION: Record<string, string> = {
  'In-state or in-tribal service area': '1',
  'Out-of-state or out-of-tribal service area': '2',
  'Out-of-country': '3',
  'Runaway or whereabouts unknown': '4',
};
export const FOSTER_MARITAL: Record<string, string> = {
  'Married couple': '1',
  'Unmarried couple': '2',
  Separated: '3',
  'Single adult': '4',
};
export const FOSTER_RELATIONSHIP: Record<string, string> = { Relative: '1', 'Non-relative': '2', Kin: '3' };
export const PLAN: Record<string, string> = {
  'Reunify with parent(s) or legal guardian(s)': '1',
  'Live with other relatives': '2',
  Adoption: '3',
  Guardianship: '4',
  'Planned permanent living arrangement': '5',
};
export const VISIT_LOCATION: Record<string, string> = { "Child's residence": '1', 'Other location': '2' };
export const EXIT_REASON: Record<string, string> = {
  'Reunify with parent(s)/legal guardian(s)': '1',
  'Live with other relatives': '2',
  Adoption: '3',
  Emancipation: '4',
  Guardianship: '5',
  'Runaway or whereabouts unknown': '6',
  'Death of child': '7',
  'Transfer to another agency': '8',
  'Not applicable': '9',
};
export const TRANSFER: Record<string, string> = {
  'State title IV-E agency': '1',
  'Tribal title IV-E agency': '2',
  'Indian tribe or tribal agency (non-IV-E)': '3',
  'Juvenile justice agency': '4',
  'Mental health agency': '5',
  'Other public agency': '6',
  'Private agency': '7',
};
export const ADOPTIVE_MARITAL: Record<string, string> = {
  'Married couple': '1',
  'Unmarried couple': '2',
  Separated: '3',
  'Single adult': '4',
  'Married but individually adopting or obtaining guardianship': '5',
};
export const ADOPTIVE_RELATIONSHIP_TAGS: [string, string][] = [
  ['E158_relationship_to_adoptive_parents_relative', 'Relative(s)'],
  ['E159_relationship_to_adoptive_parents_kin', 'Kin'],
  ['E160_relationship_to_adoptive_parents_non_relative', 'Non-relative(s)'],
  ['E161_relationship_to_adoptive_parents_foster_parent', 'Foster parent(s)'],
];
export const JURISDICTION: Record<string, string> = {
  'Intrajurisdictional adoption or guardianship': '1',
  'Interjurisdictional adoption or guardianship': '2',
  'Intercountry adoption or guardianship': '3',
};
export const AGREEMENT: Record<string, string> = {
  'No agreement': '0',
  'Title IV-E adoption assistance agreement': '1',
  'State/tribal adoption assistance agreement': '2',
  'Adoption-title IV-E agreement non-recurring expenses only': '3',
  'Adoption-title IV-E agreement Medicaid only': '4',
  'Title IV-E guardianship assistance agreement': '5',
  'State/tribal guardianship assistance agreement': '6',
};
/** State FIPS codes for (e)(6) and the agency (E1, E3), by postal code (shared from increment 183). */
export { STATE_FIPS } from '@ccwis/contracts';
