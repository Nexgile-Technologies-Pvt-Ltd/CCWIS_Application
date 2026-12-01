import * as C from './afcars-xml-codes.js';

/**
 * The AFCARS 2020 out-of-home care data file in the Children's Bureau XML format (Technical
 * Bulletin 21 v2.1 and its XSD, `schema_ooh.xsd`; QA-1, increment 57). Pure: it takes the derived
 * records and writes the elements in the schema's order with the bulletin's codes. A required
 * element without a value is written empty and listed as a problem, so the data lead sees what the
 * federal validation will reject.
 */
export interface XmlRecord {
  /** The encrypted child record number (E4). */
  readonly recordNumber: string;
  readonly elements: Record<string, unknown>;
}
export interface XmlInput {
  /** E1: the state's 2-digit FIPS code (or a tribal agency's 3-digit EPA code). */
  readonly agencyCode: string;
  /** E3: the 5-digit state and county FIPS code, or the state code plus 999. */
  readonly localAgency: string;
  /** E2 report date, YYYY-MM. */
  readonly reportMonth: string;
  readonly records: readonly XmlRecord[];
  /** The 3-digit EPA code of a tribe (E9), or null when the agency has not mapped it. */
  readonly tribeCode: (tribe: string) => string | null;
}
export interface XmlProblem {
  readonly recordNumber: string;
  readonly tag: string;
  readonly message: string;
}

type Obj = Record<string, unknown>;
const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const ymd = (d: unknown) =>
  typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d.replace(/-/g, '') : null;
const ym = (d: unknown) =>
  typeof d === 'string' && /^\d{4}-\d{2}/.test(d) ? d.slice(0, 7).replace('-', '') : null;
const str = (v: unknown) => (v === null || v === undefined ? null : String(v));
const code = (table: Record<string, string>, v: unknown) =>
  typeof v === 'string' ? (table[v] ?? null) : null;
const obj = (v: unknown): Obj => (v && typeof v === 'object' ? (v as Obj) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

class Writer {
  private readonly out: string[] = [];
  constructor(
    private readonly record: string,
    private readonly problems: XmlProblem[],
    private depth = 0,
  ) {}
  open(tag: string, attrs = '') {
    this.out.push(`${'  '.repeat(this.depth++)}<${tag}${attrs}>`);
  }
  close(tag: string) {
    this.out.push(`${'  '.repeat(--this.depth)}</${tag}>`);
  }
  /** A required element: an empty value is a problem. */
  req(tag: string, value: string | null) {
    if (value === null || value === '')
      this.problems.push({ recordNumber: this.record, tag, message: `${tag} has no value; it is required.` });
    this.opt(tag, value);
  }
  /** An element whose empty value the schema allows. */
  opt(tag: string, value: string | null) {
    this.out.push(`${'  '.repeat(this.depth)}<${tag}>${value === null ? '' : esc(value)}</${tag}>`);
  }
  text() {
    return this.out.join('\n');
  }
}

/** Tags of a foster or adoptive parent: E125–E135 / E136–E146 / E162–E172 / E173–E183. */
function fosterParent(w: Writer, n: 1 | 2, p: Obj) {
  const base = n === 1 ? 125 : 136;
  const t = (i: number, name: string) => `E${base + i}_foster_parent${n}_${name}`;
  w.req(t(0, 'birth_year'), str(p['birth']));
  w.req(t(1, 'tribal_membership'), code(C.YES_NO_UNKNOWN, p['tribal']));
  const race = obj(p['race']);
  C.RACE_TAGS.forEach(([label, tag], i) => w.req(t(2 + i, `race_${tag}`), code(C.YES_NO, race[label])));
  w.req(t(8, 'race_declined'), code(C.YES_NO, race['Declined']));
  w.req(t(9, 'hispanic_latino'), code(C.HISPANIC, p['ethnicity']));
  w.req(t(10, 'sex'), code(C.SEX, p['sex']));
}
function adoptiveParent(w: Writer, n: 1 | 2, p: Obj) {
  const base = n === 1 ? 162 : 173;
  const t = (i: number, name: string) => `E${base + i}_adoptive_parent${n}_${name}`;
  w.req(t(0, 'birth_date'), ymd(p['birth']));
  w.req(t(1, 'tribal_membership'), code(C.YES_NO_UNKNOWN, p['tribal']));
  const race = obj(p['race']);
  C.RACE_TAGS.forEach(([label, tag], i) => w.req(t(2 + i, `race_${tag}`), code(C.YES_NO, race[label])));
  w.req(t(8, 'race_declined'), code(C.YES_NO, race['Declined']));
  w.req(t(9, 'hispanic_latino'), code(C.HISPANIC, p['ethnicity']));
  w.req(t(10, 'sex'), code(C.SEX, p['sex']));
}

function child(w: Writer, el: Obj, input: XmlInput, problems: XmlProblem[], recordNumber: string) {
  w.req('E5_date_of_birth', ymd(el['b.1']));
  w.req('E6_sex', code(C.SEX, el['b.2']));
  const b4 = obj(el['b.4']);
  const b5 = obj(el['b.5']);
  w.open('E7_E12_tribal_information');
  w.opt('E7_agency_made_inquiries', code(C.YES_NO, el['b.3']));
  w.opt('E8_tribal_membership', code(C.YES_NO_UNKNOWN, b4['member']));
  w.open('E9_recognized_tribes');
  for (const tribe of arr(b4['tribes'])) {
    const epa = input.tribeCode(String(tribe));
    if (epa) w.opt('E9_recognized_tribe', epa);
    else
      problems.push({
        recordNumber,
        tag: 'E9_recognized_tribe',
        message: `Tribe "${String(tribe)}" has no EPA tribal code mapped.`,
      });
  }
  w.close('E9_recognized_tribes');
  w.opt('E10_icwa', code(C.YES_NO_UNKNOWN, b5['applies']));
  w.opt('E11_icwa_date', ymd(b5['notifiedOn']));
  w.opt('E12_icwa_notification', code(C.YES_NO, el['b.6']));
  w.close('E7_E12_tribal_information');
  const race = obj(el['b.7']);
  const raceTags = [
    'american_indian_alaska_native',
    'asian',
    'black',
    'native_hawaiian_pacific_islander',
    'white',
    'unknown',
  ];
  C.RACE_TAGS.forEach(([label], i) =>
    w.req(`E${13 + i}_child_race_${raceTags[i]}`, el['b.7'] ? code(C.YES_NO, race[label]) : null),
  );
  w.req('E19_child_race_abandoned', el['b.7'] ? '0' : null);
  w.req('E20_child_race_declined', el['b.7'] ? code(C.YES_NO, race['Declined']) : null);
  w.req('E21_child_hispanic_latino', code(C.HISPANIC, el['b.8']));
  w.req('E22_health_assessment', code(C.YES_NO, el['b.9']));
  const b10 = obj(el['b.10']);
  w.req('E23_health_conditions', code(C.HEALTH_STATUS, b10['status']));
  const conditions = b10['conditions'] ? obj(b10['conditions']) : null;
  w.open('E24_34_specific_health_conditions');
  for (const [label, tag] of C.CONDITION_TAGS)
    w.opt(tag, conditions ? code(C.CONDITION, conditions[label]) : null);
  w.close('E24_34_specific_health_conditions');
  w.req('E35_school_enrollment', code(C.ENROLLMENT, el['b.11']));
  w.opt('E36_school_highest_completed', code(C.EDUCATION_LEVEL, el['b.12']));
  w.req('E37_school_special_education', code(C.YES_NO, el['b.14']));
  const b13 = obj(el['b.13']);
  w.opt('E38_pregnant', code(C.YES_NO, b13['pregnant']));
  w.req('E39_fathered_or_bore_child', code(C.YES_NO, b13['parenting']));
  w.req('E40_child_and_children_together', code(C.PLACED_TOGETHER, b13['placedTogether']));
  const b15 = obj(el['b.15']);
  w.req('E41_prior_adoption', code(C.PRIOR, b15['answer']));
  w.open('E42_E43_prior_adoption_information');
  w.opt('E42_prior_adoption_date', ym(b15['month']));
  w.opt('E43_prior_adoption_intercountry', code(C.YES_NO, b15['intercountry']));
  w.close('E42_E43_prior_adoption_information');
  const b16 = obj(el['b.16']);
  w.req('E44_prior_guardianship', code(C.PRIOR, b16['answer']));
  w.opt('E45_prior_guardianship_date', ym(b16['month']));
  // (b)(17) is not derived yet (increment 31): the file carries it empty and lists it.
  w.req('E46_support_assistance', null);
  w.open('E47_E54_type_financial_assistance');
  for (const tag of [
    'E47_state_tribal_adoption_assistance',
    'E48_state_tribal_foster_care',
    'E49_adoption_subsidy',
    'E50_guardianship_assistance',
    'E51_tanf_assistance',
    'E52_title_iv_b',
    'E53_chafee_foster_program',
    'E54_other_financial_support',
  ])
    w.req(tag, null);
  w.close('E47_E54_type_financial_assistance');
  w.req('E55_foster_care_payment', code(C.YES_NO, el['b.18']));
  w.req('E56_total_siblings', str(el['b.19']));
  w.open('E57_E58_siblings_in_foster_care');
  w.opt('E57_siblings_in_foster_care', str(el['b.20']));
  w.opt('E58_siblings_in_living_arrangement', str(el['b.21']));
  w.close('E57_E58_siblings_in_foster_care');
  const year = (v: unknown) =>
    typeof v === 'string' && /^\d{4}$/.test(v)
      ? v
      : v === 'abandoned'
        ? '7777'
        : v === 'not applicable'
          ? '9999'
          : null;
  w.req('E59_first_parent_birth_year', year(el['c.1']));
  w.req('E60_second_parent_birth_year', year(el['c.2']));
  w.opt('E61_tribal_membership_mother', code(C.YES_NO_UNKNOWN, el['c.3']));
  w.opt('E62_tribal_membership_father', code(C.YES_NO_UNKNOWN, el['c.4']));
  const tpr = arr(el['c.5']).map(obj);
  w.open('E63_E68_termination_of_parental_rights');
  tpr.slice(0, 2).forEach((p, i) => {
    const n = i + 1;
    w.open(n === 1 ? 'tpr_first_parent' : 'tpr_second_parent');
    w.req(`E${62 + n}_tpr_parent${n}`, code(C.TPR, p['answer']));
    w.opt(
      `E${64 + n}_tpr_petition_date_parent${n}`,
      p['petitionOn'] === 'deceased' ? '66666666' : ymd(p['petitionOn']),
    );
    w.opt(`E${66 + n}_tpr_date_parent${n}`, ymd(p['on']));
    w.close(n === 1 ? 'tpr_first_parent' : 'tpr_second_parent');
  });
  if (tpr.length === 0) {
    w.open('tpr_first_parent');
    w.req('E63_tpr_parent1', null);
    w.opt('E65_tpr_petition_date_parent1', null);
    w.opt('E67_tpr_date_parent1', null);
    w.close('tpr_first_parent');
  }
  w.close('E63_E68_termination_of_parental_rights');
}

const within = (date: unknown, from: string, to: string | null) =>
  typeof date === 'string' && date >= from && (to === null || date < to);

function removals(w: Writer, el: Obj, input: XmlInput) {
  const eps = arr(el['d']).map(obj);
  const exits = arr(el['g']).map(obj);
  const lastIndex = eps.length - 1;
  w.open('E69_E186_removals');
  eps.forEach((d, i) => {
    const from = String(d['d1'] ?? '');
    const to = i < lastIndex ? String(eps[i + 1]!['d1'] ?? '') : null;
    const g = exits[i] ?? {};
    w.open('removal_2020');
    w.req('E69_removal_date', ymd(d['d1']));
    w.req('E70_removal_transaction_date', ymd(d['d2']));
    w.req('E71_removal_environment', code(C.ENVIRONMENT, d['d3']));
    w.req('E3_local_agency', input.localAgency);
    const circumstances = new Set(arr(d['d4']).map(String));
    const runaway = arr(el['e'])
      .map(obj)
      .some((a) => within(a['e1'], from, to) && a['e3'] === 'Runaway');
    for (const [tag, label] of C.CIRCUMSTANCE_TAGS)
      w.req(
        tag,
        // Increment 176: runaway is also a CJAMS circumstance at removal.
        tag === 'E72_runaway'
          ? runaway || circumstances.has('Runaway')
            ? '1'
            : '0'
          : label && circumstances.has(label)
            ? '1'
            : '0',
      );
    arrangements(
      w,
      arr(el['e'])
        .map(obj)
        .filter((a) => within(a['e1'], from, to)),
    );
    w.open('E147_E148_permanency_plans');
    for (const p of arr(el['f'])
      .map(obj)
      .filter((x) => x['f2'] && within(x['f2'], from, to))) {
      w.open('permanency_plan');
      w.req('E147_permanency_plan_date', ymd(p['f2']));
      w.req('E148_permanency_plan_type', code(C.PLAN, p['f1']));
      w.close('permanency_plan');
    }
    w.close('E147_E148_permanency_plans');
    w.open('E149_periodic_reviews');
    for (const r of arr(el['f.3']).filter((x) => within(x, from, to)))
      w.opt('E149_periodic_review_date', ymd(r));
    w.close('E149_periodic_reviews');
    w.open('E150_permanency_hearings');
    for (const r of arr(el['f.4']).filter((x) => within(x, from, to)))
      w.opt('E150_permanency_hearing_date', ymd(r));
    w.close('E150_permanency_hearings');
    w.open('E151_E152_case_worker_visits');
    for (const v of arr(el['visits'])
      .map(obj)
      .filter((x) => within(x['f5'], from, to))) {
      w.open('case_worker_visit');
      w.req('E151_case_worker_visit_date', ymd(v['f5']));
      w.req('E152_case_worker_visit_location', code(C.VISIT_LOCATION, v['f6']));
      w.close('case_worker_visit');
    }
    w.close('E151_E152_case_worker_visits');
    w.opt('E153_exit_date', ymd(g['g1']));
    w.opt('E154_exit_transaction_date', ymd(g['g2']));
    w.req('E155_exit_reason', code(C.EXIT_REASON, g['g3']));
    w.opt('E156_transfer_to_another_agency', code(C.TRANSFER, g['g4']));
    w.open('E157_E186_adoptive_parents_information');
    if (i === lastIndex && el['h.1'] !== undefined) adoptive(w, el);
    w.close('E157_E186_adoptive_parents_information');
    w.close('removal_2020');
  });
  w.close('E69_E186_removals');
}

function arrangements(w: Writer, list: Obj[]) {
  w.open('E112_E146_living_arrangements');
  for (const a of list) {
    const home = a['e2'] === 'yes';
    w.open('living_arrangement');
    w.req('E112_date_living_arrangement', ymd(a['e1']));
    w.req('E113_foster_family_home', code(C.YES_NO, a['e2']));
    w.open('E114_E146_foster_family_home_type');
    if (home) {
      for (const [tag, label] of C.HOME_TYPE_TAGS) w.opt(tag, a['e3'] === label ? '1' : '0');
      const f = obj(a['foster']);
      w.open('E123_E146_foster_parent_information');
      w.req('E123_marital_status_of_foster_parents', code(C.FOSTER_MARITAL, f['e7']));
      w.req('E124_relationship_to_foster_parents', code(C.FOSTER_RELATIONSHIP, f['e8']));
      w.open('E125_E135_first_foster_parent_information');
      fosterParent(w, 1, obj(f['parent1']));
      w.close('E125_E135_first_foster_parent_information');
      w.open('E136_E146_second_foster_parent_information');
      if (f['parent2']) fosterParent(w, 2, obj(f['parent2']));
      w.close('E136_E146_second_foster_parent_information');
      w.close('E123_E146_foster_parent_information');
    }
    w.close('E114_E146_foster_family_home_type');
    w.opt('E120_other_living_arrangement_type', home ? null : code(C.OTHER_ARRANGEMENT, a['e3']));
    w.req('E121_location_of_living_arrangement', code(C.LOCATION, a['e5']));
    w.opt(
      'E122_jurisdiction_or_country',
      typeof a['e6'] === 'string' ? (C.STATE_FIPS[a['e6']] ?? a['e6']) : null,
    );
    w.close('living_arrangement');
  }
  w.close('E112_E146_living_arrangements');
}

function adoptive(w: Writer, el: Obj) {
  w.opt('E157_marital_status_of_adoptive_parents', code(C.ADOPTIVE_MARITAL, el['h.1']));
  const h2 = el['h.2'] ? obj(el['h.2']) : null;
  for (const [tag, label] of C.ADOPTIVE_RELATIONSHIP_TAGS)
    w.opt(tag, h2 ? (h2[label] === 'applies' ? '1' : '0') : null);
  const h3 = obj(el['h.3']);
  w.open('E162_E172_first_adoptive_parent_information');
  adoptiveParent(w, 1, obj(h3['parent1']));
  w.close('E162_E172_first_adoptive_parent_information');
  w.open('E173_E183_second_adoptive_parent_information');
  if (h3['parent2']) adoptiveParent(w, 2, obj(h3['parent2']));
  w.close('E173_E183_second_adoptive_parent_information');
  w.opt('E184_inter_intrajurisdictional_adoption', code(C.JURISDICTION, el['h.13']));
  w.opt('E185_assistance_agreement_type', code(C.AGREEMENT, el['h.14']));
  w.opt('E186_siblings_in_adoptive_home', el['h.15'] === 'not applicable' ? '99' : str(el['h.15']));
}

function trafficking(w: Writer, el: Obj) {
  const eps = arr(el['d']).map(obj);
  const last = eps.at(-1) ?? {};
  const d5 = obj(last['d5']);
  const d6 = obj(last['d6']);
  w.req('E106_prior_victim_sex_trafficking', code(C.YES_NO, d5['victim']));
  w.open('E107_E108_prior_victim_sex_trafficking_reporting');
  w.opt('E107_prior_victim_sex_trafficking_reported', code(C.YES_NO, d5['reported']));
  if (d5['date']) w.opt('E108_prior_victim_sex_trafficking_reported_date', ymd(d5['date']));
  w.close('E107_E108_prior_victim_sex_trafficking_reporting');
  w.req('E109_victim_sex_trafficking', code(C.YES_NO, d6['victim']));
  w.open('E110_E111_victim_sex_trafficking_reporting');
  w.opt('E110_victim_sex_trafficking_reported', code(C.YES_NO, d6['reported']));
  for (const d of arr(d6['dates'])) w.opt('E111_victim_sex_trafficking_reported_date', ymd(d));
  w.close('E110_E111_victim_sex_trafficking_reporting');
}

export function buildAfcarsXml(input: XmlInput): { xml: string; problems: XmlProblem[] } {
  const problems: XmlProblem[] = [];
  const parts = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<acf:data xmlns:acf="http://www.acf.hhs.gov">',
    `  <E1_title_iv_agency>${esc(input.agencyCode)}</E1_title_iv_agency>`,
    `  <E2_report_date>${input.reportMonth.replace('-', '')}</E2_report_date>`,
    '  <records>',
  ];
  for (const r of input.records) {
    const w = new Writer(r.recordNumber, problems, 2);
    w.open('record');
    w.opt('E4_child_record_number', r.recordNumber);
    child(w, r.elements, input, problems, r.recordNumber);
    removals(w, r.elements, input);
    trafficking(w, r.elements);
    w.close('record');
    parts.push(w.text());
  }
  parts.push('  </records>', '</acf:data>', '');
  return { xml: parts.join('\n'), problems };
}
