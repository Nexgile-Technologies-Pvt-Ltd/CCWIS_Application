/**
 * The AFCARS 2020 out-of-home care elements (45 CFR 1355.44; CORE: federal law, the same for every
 * agency). `built` says whether this product derives the element yet; elements not built are left
 * out of the file, never defaulted (1355.43(d)), and listed so the agency sees the gap.
 */
export interface AfcarsElement {
  readonly key: string;
  readonly cite: string;
  readonly label: string;
  readonly built: boolean;
  /** Only records with an exit (section (g)), or an exit to adoption or guardianship ((h)), count. */
  readonly onlyWhen?: 'exit' | 'permanency-exit';
  readonly note?: string;
}

const el = (key: string, label: string, built: boolean, note?: string): AfcarsElement => {
  const [section, number] = key.split('.');
  return {
    key,
    cite: `1355.44(${section})(${number})`,
    label,
    built,
    ...(section === 'g' ? { onlyWhen: 'exit' as const } : {}),
    ...(section === 'h' ? { onlyWhen: 'permanency-exit' as const } : {}),
    ...(note ? { note } : {}),
  };
};

export const AFCARS_ELEMENTS: readonly AfcarsElement[] = [
  el(
    'a.1',
    'Title IV-E agency',
    false,
    'The agency code comes with the file format (ACF technical bulletin).',
  ),
  el('a.2', 'Report date', true),
  el('a.3', 'Local agency', false, 'The county or local agency code is not recorded on the case yet.'),
  el(
    'a.4',
    'Child record number',
    true,
    'A stable, non-identifying number; the ACF encryption method is to be confirmed.',
  ),
  el('b.1', "Child's date of birth", true),
  el('b.2', "Child's sex", true),
  el('b.3', 'Reason to know a child is an Indian child (inquiry made)', true),
  el(
    'b.4',
    "Child's tribal membership",
    true,
    "Tribes are reported as the agency's tribe codes until the ACF format is built.",
  ),
  el('b.5', 'Application of ICWA', true),
  el('b.6', 'Notification', true),
  el('b.7', "Child's race", true),
  el('b.8', "Child's Hispanic or Latino ethnicity", true),
  el('b.9', 'Health assessment', true),
  el('b.10', 'Health, behavioral or mental health conditions', true),
  el('b.11', 'School enrollment', true),
  el('b.12', 'Educational level', true),
  el('b.13', 'Pregnant or parenting', true),
  el('b.14', 'Special education', true),
  el('b.15', 'Prior adoption', true),
  el('b.16', 'Prior guardianship', true),
  el('b.17', 'Child financial and medical assistance', false),
  el(
    'b.18',
    'Title IV-E foster care during report period',
    true,
    'Derived from the approved IV-E determination (reimbursable).',
  ),
  el('b.19', 'Total number of siblings', true),
  el('b.20', 'Siblings in foster care', true),
  el('b.21', 'Siblings in living arrangement', true),
  el('c.1', 'Year of birth of first parent or legal guardian', true),
  el('c.2', 'Year of birth of second parent or legal guardian', true),
  el(
    'c.3',
    'Tribal membership mother',
    true,
    'Yes when the mother has a recorded tribal affiliation; otherwise unknown.',
  ),
  el(
    'c.4',
    'Tribal membership father',
    true,
    'Yes when the father has a recorded tribal affiliation; otherwise unknown.',
  ),
  el('c.5', 'Termination/modification of parental rights', true),
  el('d.1', "Date of child's removal", true),
  el('d.2', 'Removal transaction date', true),
  el('d.3', 'Environment at removal', true),
  el('d.4', 'Child and family circumstances at removal', true),
  el('d.5', 'Victim of sex trafficking prior to entering foster care', true),
  el('d.6', 'Victim of sex trafficking while in foster care', true),
  el('e.1', 'Date of living arrangement', true),
  el('e.2', 'Foster family home', true),
  el(
    'e.3',
    'Foster family home type / other living arrangement type',
    true,
    'Reports 1355.44(e)(3) and (e)(4) together.',
  ),
  el('e.5', 'Location of living arrangement', true),
  el(
    'e.6',
    'Jurisdiction or country where the child is living',
    true,
    'Reported with (e)(5) when out of state or out of the country.',
  ),
  el(
    'e.7',
    'Foster parents: marital status, relationship, birth year, tribal membership, race, ethnicity, sex',
    true,
    'Reports (e)(7)–(e)(18) together, from the provider household (Q38-1).',
  ),
  el('f.1', 'Permanency plan', true),
  el('f.2', 'Date of permanency plan', true),
  el('f.3', 'Date of periodic review(s)', true),
  el('f.4', 'Date of permanency hearing(s)', true),
  el('f.5', 'Caseworker visit dates', true),
  el('f.6', 'Caseworker visit locations', true),
  el('h.1', 'Marital status of adoptive parent(s) or guardian(s)', true),
  el('h.2', "Child's relationship to adoptive parent(s) or guardian(s)", true),
  el(
    'h.3',
    'Adoptive parents or guardians: dates of birth, tribal membership, race, ethnicity, sex',
    true,
    "Reports (h)(3)–(h)(12) together, from the adoptive or guardian home's household (Q38-1).",
  ),
  el('h.13', 'Inter/intrajurisdictional adoption or guardianship', true),
  el(
    'h.14',
    'Assistance agreement type',
    true,
    "From the subsidy agreement's type (title IV-E or state/tribal; ADR-014).",
  ),
  el('h.15', 'Siblings in adoptive or guardianship home', true),
  el('g.1', 'Date of exit', true),
  el('g.2', 'Exit transaction date', true),
  el('g.3', 'Exit reason', true),
  el('g.4', 'Transfer to another agency', true),
];

export const BUILT_ELEMENTS = AFCARS_ELEMENTS.filter((e) => e.built && !e.key.startsWith('a.'));
