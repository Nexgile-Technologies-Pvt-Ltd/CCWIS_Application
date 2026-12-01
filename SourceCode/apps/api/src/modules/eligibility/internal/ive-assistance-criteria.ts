import { answers, type Criterion, criterion as c } from './ive-components.js';

/**
 * Title IV-E adoption and guardianship assistance criteria (increment 171; FD 12, FD 13). Pure:
 * inherited facts and the worksheet in, criteria out; the outcome tables (`ive.aca-applicability`,
 * `ive.adoption-outcome`, `ive.gap-outcome`, `ive.assistance-redetermination-outcome`) decide.
 * A worksheet answer wins over the inherited value (FD 12: inherited fields are "Editable").
 */
type Answers = Readonly<Record<string, unknown>> | null;

/** Whole years on a date. */
export function ageOn(birthDate: string, on: string): number {
  const [by, bm, bd] = birthDate.split('-').map(Number) as [number, number, number];
  const [y, m, d] = on.split('-').map(Number) as [number, number, number];
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}

/** The last day of the federal fiscal year (September 30) a date falls in. */
export function ffyEnd(date: string): string {
  const [y, m] = date.split('-').map(Number) as [number, number];
  return `${m >= 10 ? y + 1 : y}-09-30`;
}

export interface AcaFacts {
  readonly birthDate: string | null;
  /** The ACA the case worker sent. */
  readonly aca: Answers;
  /** `ive.applicable-child-age` minimum age for the agreement date (-1 none), or null without a date. */
  readonly minAge: number | null;
}

/** Applicable child (42 U.S.C. 673(e); mapping rows 333–338): by age, 60 months in care, sibling. */
export function acaCriteria(f: AcaFacts): Criterion[] {
  const w = answers(f.aca);
  const agreement = w.str('agreementSignOn');
  let age: Criterion;
  if (!f.birthDate || !agreement || f.minAge === null)
    age = c(
      'age',
      'applicability',
      'Applicable by age',
      'missing',
      'Record the birth date and the agreement sign date',
    );
  else {
    const at = ageOn(f.birthDate, ffyEnd(agreement));
    age =
      f.minAge >= 0 && at >= f.minAge
        ? c(
            'age',
            'applicability',
            'Applicable by age',
            'pass',
            `Age ${at} by the end of the fiscal year (applicable from ${f.minAge})`,
          )
        : c(
            'age',
            'applicability',
            'Applicable by age',
            'fail',
            `Age ${at} by the end of the fiscal year: none of the ages apply`,
          );
  }
  const yes = (k: string, key: string, label: string) =>
    c(key, 'applicability', label, w.str(k) === 'yes' ? 'pass' : 'fail', w.str(k) === 'yes' ? 'Yes' : 'No');
  return [
    age,
    yes('inCare60', 'inCare60', 'In care 60 months or more'),
    yes('siblingOfApplicable', 'sibling', 'Sibling of an applicable child placed in the same home'),
  ];
}

export interface AdoptionFacts {
  readonly worksheet: Answers;
  readonly birthDate: string | null;
  readonly usCitizen: string | null;
  /** Inherited defaults (finalisation, TPR) the worksheet may override. */
  readonly inherited: Readonly<Record<string, unknown>>;
  /** The approved ACA's status (applicable | non-applicable) and answers, or null. */
  readonly applicability: string | null;
  readonly aca: Answers;
  /** The child's approved IV-E foster care outcome (FD 12 Section B.4 AFDC eligible), or null. */
  readonly fosterCareOutcome: string | null;
}

/** Adoption assistance (FD 12 Sections A–C; 42 U.S.C. 673(a)(2), (c); 45 CFR 1356.40). */
export function adoptionCriteria(f: AdoptionFacts): Criterion[] {
  const merged = {
    ...f.inherited,
    ...Object.fromEntries(Object.entries(f.worksheet ?? {}).filter(([, v]) => v !== null && v !== '')),
  };
  const w = answers(merged);
  const out: Criterion[] = [];
  // A.1: the agreement signed by the parents and the agency before finalisation (1356.40(b)(1)).
  const fin = w.str('finalizedOn');
  const signed = [
    w.str('parent1SignedOn'),
    w.raw['singleParent'] === true ? 'n/a' : w.str('parent2SignedOn'),
    w.str('agencySignedOn'),
  ];
  const ag = (r: string, why: string) =>
    c('agreement', 'agreement', 'Adoption assistance agreement before finalization', r, why);
  if (signed.some((d) => !d)) out.push(ag('missing', 'Record the agreement signature dates'));
  else if (fin && signed.some((d) => d !== 'n/a' && d > fin))
    out.push(ag('fail', `The agreement was signed after the adoption was finalized (${fin})`));
  else
    out.push(
      ag('pass', fin ? `Signed before finalization on ${fin}` : 'Signed; finalization not yet recorded'),
    );
  // A.2c: cannot or should not return home (673(c)(1)(A), (c)(2)(A)).
  const ret = (r: string, why: string) =>
    c('special-needs-return', 'special-needs', 'Cannot or should not return to the parents', r, why);
  if (w.str('tprBoth') === 'yes' || w.str('canReturn') === 'no' || w.str('otherReason'))
    out.push(ret('pass', w.str('tprBoth') === 'yes' ? 'TPR granted to both parents' : 'Cannot return home'));
  else if (w.str('canReturn') === 'yes') out.push(ret('fail', 'The child can return home'));
  else out.push(ret('missing', 'Record the TPR or why the child cannot return home'));
  // A.2a: a specific factor or condition; race or ethnicity only with another factor.
  // A stored multiselect of one value reads back as that value (forms module), so both shapes count.
  const raw = merged['factors'];
  const factors = Array.isArray(raw) ? (raw as string[]) : typeof raw === 'string' && raw ? [raw] : [];
  const real = factors.filter((x) => x !== 'race-ethnicity');
  const fac = (r: string, why: string) =>
    c('special-needs-factor', 'special-needs', 'Special needs: difficult to place', r, why);
  if (real.length || w.str('medicalCondition') === 'yes')
    out.push(fac('pass', `${real.length || 1} factor(s)`));
  else if (factors.length)
    out.push(fac('fail', 'Race or ethnicity can only be in combination with one of the other factors'));
  else
    out.push(
      fac(w.str('medicalCondition') === 'no' ? 'fail' : 'missing', 'Select the special needs factors'),
    );
  // A.2b: reasonable efforts to place without assistance, or the best-interest exception.
  const eff = (r: string, why: string) =>
    c('special-needs-efforts', 'special-needs', 'Efforts to place without assistance', r, why);
  if (w.str('effortsMade') === 'yes' || w.str('exceptionGranted') === 'yes')
    out.push(
      eff(
        'pass',
        w.str('effortsMade') === 'yes' ? 'Efforts made' : 'Exception granted in the child’s best interests',
      ),
    );
  else if (w.str('effortsMade') === 'no') out.push(eff('fail', 'No efforts and no exception'));
  else out.push(eff('missing', 'Record the efforts to place without assistance'));
  // A.3 and A.4: citizenship and age (inherited from the person).
  out.push(
    f.usCitizen === 'yes' || w.str('qualifiedAlien') === 'yes'
      ? c('citizenship', 'demographics', 'US citizen or qualified alien', 'pass', 'Yes')
      : w.str('qualifiedAlien') === 'no'
        ? c(
            'citizenship',
            'demographics',
            'US citizen or qualified alien',
            'fail',
            'Not a US citizen or qualified alien',
          )
        : c(
            'citizenship',
            'demographics',
            'US citizen or qualified alien',
            'missing',
            'Record citizenship on the person profile',
          ),
  );
  const onDate = w.str('parent1SignedOn') || w.str('agencySignedOn');
  out.push(
    !f.birthDate || !onDate
      ? c(
          'age',
          'demographics',
          'Under 18 at the agreement',
          'missing',
          'Record the birth date and the agreement date',
        )
      : ageOn(f.birthDate, onDate) < 18
        ? c(
            'age',
            'demographics',
            'Under 18 at the agreement',
            'pass',
            `${ageOn(f.birthDate, onDate)} at the agreement`,
          )
        : c(
            'age',
            'demographics',
            'Under 18 at the agreement',
            'fail',
            `${ageOn(f.birthDate, onDate)} at the agreement`,
          ),
  );
  out.push(eligibilityPath(f, w));
  return out;
}

/** Section B: the path to eligibility, by the child's applicability (673(a)(2)(A)(i), (ii)). */
function eligibilityPath(f: AdoptionFacts, w: ReturnType<typeof answers>): Criterion {
  const p = (r: string, why: string) => c('eligibility-path', 'eligibility', 'Section B eligibility', r, why);
  if (!f.applicability) return p('missing', 'The Applicable Child Assessment is not approved');
  const aca = answers(f.aca);
  const ssi = w.str('ssiEligible') === 'yes' || aca.str('currentSsiEligible') === 'yes';
  const minor = w.str('minorParent') === 'yes';
  const previous = w.str('previouslyAdopted') === 'yes' && w.str('previousIveStatus').startsWith('eligible');
  if (f.applicability === 'applicable') {
    const removal = aca.str('involuntaryCtw') === 'yes' || aca.str('vpa') === 'yes';
    const why = removal
      ? 'Removed by court order or VPA'
      : ssi
        ? 'SSI eligible'
        : minor
          ? 'Child of a minor parent'
          : previous
            ? 'Previous IV-E adoption assistance'
            : '';
    return why
      ? p('pass', `Applicable child: ${why}`)
      : p('fail', 'Applicable child: no removal, SSI, minor parent or previous assistance');
  }
  const afdc = f.fosterCareOutcome?.startsWith('eligible') ?? false;
  const why = afdc
    ? 'AFDC eligible (IV-E foster care)'
    : ssi
      ? 'SSI eligible'
      : minor
        ? 'Child of a minor parent'
        : previous
          ? 'Previous IV-E adoption assistance'
          : '';
  if (why) return p('pass', `Non-applicable child: ${why}`);
  return f.fosterCareOutcome === null && !w.has('ssiEligible')
    ? p('missing', 'Non-applicable child: the IV-E foster care determination or SSI is needed')
    : p('fail', 'Non-applicable child: not AFDC, SSI, minor parent or previous assistance eligible');
}

/** Guardianship assistance (FD 13; 42 U.S.C. 673(d)(1), (d)(3); 671(a)(20)(C)). */
export function gapCriteria(worksheet: Answers, inherited: Readonly<Record<string, unknown>>): Criterion[] {
  const merged = {
    ...inherited,
    ...Object.fromEntries(Object.entries(worksheet ?? {}).filter(([, v]) => v !== null && v !== '')),
  };
  const w = answers(merged);
  const yn = (key: string, field: string, label: string, citation: string) =>
    c(
      key,
      'reimbursement',
      label,
      w.str(field) === 'yes' ? 'pass' : w.str(field) === 'no' ? 'fail' : 'missing',
      citation,
    );
  const fc =
    w.str('siblingException') === 'is-sibling'
      ? c(
          'fc-eligible',
          'reimbursement',
          'IV-E foster care eligible six months with the guardian',
          'pass',
          'Sibling exception (673(d)(3)(B))',
        )
      : yn(
          'fc-eligible',
          'fcEligible6Months',
          'IV-E foster care eligible six months with the guardian',
          '673(d)(3)(A)(i)',
        );
  const decree = w.str('decreeAt').slice(0, 10);
  const signed = w.str('primaryAgreementSignedOn');
  const agreement = !signed
    ? c(
        'agreement',
        'guardian',
        'Agreement signed before the guardianship',
        'missing',
        'Record the agreement signed date',
      )
    : decree && signed > decree
      ? c(
          'agreement',
          'guardian',
          'Agreement signed before the guardianship',
          'fail',
          `Signed after the decree (${decree})`,
        )
      : c('agreement', 'guardian', 'Agreement signed before the guardianship', 'pass', `Signed on ${signed}`);
  const checks = ['primarySafetyFbiOn', 'primarySafetyStateOn', 'primarySafetyRegistryOn'].every((k) =>
    w.has(k),
  );
  return [
    yn('removal', 'removedPursuant', 'Removed by VPA or court determination', '673(d)(3)(A)(i)'),
    fc,
    yn('relative-guardian', 'primaryIsRelative', 'The guardian is a relative', '673(d)(3)(A)(iii)'),
    agreement,
    c(
      'safety-checks',
      'safety',
      'Criminal and abuse registry checks',
      checks ? 'pass' : 'missing',
      checks ? 'Recorded' : 'Record the FBI, State and registry check dates',
    ),
    c(
      'home-approval',
      'general',
      'Home approved',
      w.has('homeApprovalOn') ? 'pass' : 'missing',
      w.has('homeApprovalOn') ? `Approved ${w.str('homeApprovalOn')}` : 'Record the date of home approval',
    ),
  ];
}

/** 18–21 redetermination (FD 12; S3-MX r150–r152, r156–r158). */
export function assistanceRedetCriteria(
  age: number | null,
  extensionAge: number,
  conditions: {
    anyMet: boolean;
    conditions: readonly { key: string; met: boolean; source: string | null }[];
  } | null,
): Criterion[] {
  const a =
    age === null
      ? c('age', 'demographics', 'Age 18 to the extension age', 'missing', 'Date of birth not recorded')
      : age < extensionAge
        ? c('age', 'demographics', 'Age 18 to the extension age', 'pass', `${age}`)
        : c('age', 'demographics', 'Age 18 to the extension age', 'fail', `${age}: past ${extensionAge}`);
  const met = conditions?.conditions.filter((x) => x.met) ?? [];
  return [
    a,
    met.length
      ? c(
          'extended',
          'demographics',
          '18–21 criteria (education, employment, disability, employment barrier)',
          'pass',
          met.map((x) => x.source ?? x.key).join('; '),
        )
      : c(
          'extended',
          'demographics',
          '18–21 criteria (education, employment, disability, employment barrier)',
          'fail',
          'No current education, employment, program or medical condition on the person record',
        ),
  ];
}
