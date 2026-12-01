import {
  addMonths,
  answers,
  type Criterion,
  criterion as c,
  daysBetween,
  type IveParameters,
  type OrderFact,
} from './ive-components.js';
import { type DeemedIncomeResult, dollars } from './deemed-income.js';

/**
 * Title IV-E foster care initial determination criteria (FD 11 Legal / AFDC Relatedness /
 * Placement / Other criteria; increment 170). Pure. The removal, court and person facts are
 * inherited from the case; the worksheet holds what the specialist enters; `ive.foster-care-outcome`
 * turns the criteria into the outcome.
 */
export interface InitialFacts {
  /** `YYYY-MM-DD` of the physical removal, in the agency's time zone. */
  readonly removedOn: string;
  readonly today: string;
  /** removal-manner: court-ordered | voluntary | not-yet-determined. */
  readonly manner: string;
  /** Person profile "safe haven baby" (FD 11: removal type 'Safe heaven removal'). */
  readonly safeHaven: boolean;
  readonly ageAtRemoval: number | null;
  /** Person profile "Is a US citizen?" (yes-no-unknown), or null. */
  readonly usCitizen: string | null;
  readonly orders: readonly OrderFact[];
  readonly worksheet: Readonly<Record<string, unknown>> | null;
  /** The household's deemed income (Income Summary), or null when no household is recorded. */
  readonly income: DeemedIncomeResult | null;
  /** Countable assets of the assistance unit in cents, or null when no household is recorded. */
  readonly assetsCents: number | null;
  /** Before increment 170 (worksheet v2): the need standard in dollars for the entered size. */
  readonly legacyMonthlyNeed?: number | null;
  /** Reimbursability of the placement in the period: licensed | unlicensed | none. */
  readonly placement: string;
}

const LIVED = 'Lived with a specified relative within six months';

/** Removal type and the judicial determinations (Legal step). */
function legalCriteria(f: InitialFacts, p: IveParameters): Criterion[] {
  const w = answers(f.worksheet);
  const out: Criterion[] = [];
  const type = (r: string, why: string) => c('removal-type', 'removal-type', 'Type of removal', r, why);
  if (f.safeHaven) out.push(type('pass', 'Safe haven baby (person profile)'));
  else if (f.manner === 'court-ordered') out.push(type('pass', 'Court-ordered removal'));
  else if (f.manner === 'voluntary')
    out.push(
      w.has('vpaType')
        ? type('pass', `Voluntary placement agreement: ${w.str('vpaType')}`)
        : type('missing', 'Record the type of voluntary placement agreement'),
    );
  else out.push(type('missing', 'The type of removal is not yet determined'));

  const resp = w.str('agencyResponsible');
  out.push(
    c(
      'agency-responsible',
      'court-order',
      'IV-E agency responsible for placement and care',
      resp === 'yes' ? 'pass' : resp === 'no' ? 'fail' : 'missing',
      resp === 'yes'
        ? 'Yes'
        : resp === 'no'
          ? 'The agency is not responsible for placement and care'
          : 'Answer "Is IV-E agency responsible for placement and care?"',
    ),
  );

  if (f.manner === 'voluntary' && !f.safeHaven) {
    const why = `Voluntary placement: the judicial finding is checked at the ${p.vpaDays}-day redetermination`;
    out.push(c('court-ctw', 'court-order', 'Contrary to the welfare', 'pass', why));
    out.push(c('court-re', 'court-order', 'Reasonable efforts to prevent removal', 'pass', why));
    return out;
  }
  const after = f.orders.filter((o) => o.orderedOn >= f.removedOn);
  const first = after.find((o) => o.contraryToWelfare !== null);
  out.push(
    !first
      ? c(
          'court-ctw',
          'court-order',
          'Contrary to the welfare',
          'missing',
          'No court order with a contrary-to-welfare finding yet',
        )
      : first.contraryToWelfare
        ? {
            ...c(
              'court-ctw',
              'court-order',
              'Contrary to the welfare',
              'pass',
              `Contrary to the welfare in the first ruling (${first.orderedOn})`,
            ),
            on: first.orderedOn,
          }
        : c(
            'court-ctw',
            'court-order',
            'Contrary to the welfare',
            'fail',
            `The first ruling (${first.orderedOn}) did not find contrary to the welfare`,
          ),
  );
  const re = (r: string, why: string) =>
    c('court-re', 'court-order', 'Reasonable efforts to prevent removal', r, why);
  const within = after.filter((o) => daysBetween(f.removedOn, o.orderedOn) <= p.reasonableEffortsDays);
  const found = within.find((o) => o.reasonableEffortsPrevent === true);
  // Increment 188 (IVE-FC-33): the finding's date decides the first claimable month.
  if (found) out.push({ ...re('pass', 'Reasonable efforts found'), on: found.orderedOn });
  else if (w.str('emergencyEfforts') === 'yes')
    out.push(re('pass', 'Reasonable efforts not necessary due to emergent circumstances'));
  else if (within.some((o) => o.reasonableEffortsPrevent === false))
    out.push(re('fail', 'The court found no reasonable efforts to prevent removal'));
  else
    out.push(
      daysBetween(f.removedOn, f.today) <= p.reasonableEffortsDays
        ? re('missing', `Reasonable-efforts finding due within ${p.reasonableEffortsDays} days of removal`)
        : re('fail', `No reasonable-efforts finding within ${p.reasonableEffortsDays} days of removal`),
    );
  return out;
}

/** Removal home: removed from a specified relative, and lived with one within six months. */
function removalHome(f: InitialFacts, p: IveParameters, safeHavenMet: boolean): Criterion[] {
  const w = answers(f.worksheet);
  const from = (r: string, why: string) =>
    c('relative-removed-from', 'removal-home', 'Removed from a specified relative', r, why);
  const lived = (r: string, why: string) => c('relative-lived-with', 'removal-home', LIVED, r, why);
  if (safeHavenMet)
    return [
      from('pass', 'Safe haven baby: parents unknown'),
      lived('pass', 'Safe haven baby: parents unknown'),
    ];
  const rows = w.rows('specifiedRelatives');
  if (!rows.length && w.raw['livedWithRelative'] !== undefined) {
    // A worksheet saved before increment 170 (v2): a checkbox and a relationship category.
    const ok = w.raw['livedWithRelative'] === true && w.has('specifiedRelative');
    return [
      from(
        ok ? 'pass' : w.raw['livedWithRelative'] === false ? 'fail' : 'missing',
        ok ? `Lived with ${w.str('specifiedRelative')}` : 'Name the specified relative',
      ),
      lived(
        ok ? 'pass' : w.raw['livedWithRelative'] === false ? 'fail' : 'missing',
        ok ? 'Recorded on the worksheet' : 'Not living with a specified relative within six months',
      ),
    ];
  }
  if (!rows.length)
    return [from('missing', 'Add the specified relatives'), lived('missing', 'Add the specified relatives')];
  const people = rows.map((r) => String(r['person'] ?? ''));
  const subject = w.str('ctwSubject');
  const removedFrom =
    f.manner === 'voluntary'
      ? from('pass', 'Voluntary placement by a specified relative')
      : !subject
        ? from('missing', 'Select the name of the subject of the CTW finding')
        : people.includes(subject)
          ? from('pass', 'The subject of the CTW finding is a specified relative')
          : from('fail', 'The child was not removed from a specified relative');
  const since = addMonths(f.removedOn, -(p.relativeMonths ?? 6));
  const dates = rows
    .map((r) => String(r['lastLivedWithOn'] ?? ''))
    .filter(Boolean)
    .sort();
  const latest = dates[dates.length - 1];
  return [
    removedFrom,
    !latest
      ? lived('missing', 'Record the date the child last lived with the specified relative')
      : latest >= since
        ? lived('pass', `Last lived with a specified relative on ${latest}`)
        : lived('fail', `Last lived with a specified relative on ${latest}, before ${since}`),
  ];
}

/** Deprivation per parent (FD 11 img28): one deprived row with the factor's details passes. */
function deprivation(f: InitialFacts, safeHavenMet: boolean): Criterion {
  const w = answers(f.worksheet);
  const d = (r: string, why: string) =>
    c('deprivation', 'deprivation', 'Deprivation of parental support or care', r, why);
  if (safeHavenMet) return d('pass', 'Safe haven baby: continued absence of the parents');
  const rows = w.rows('deprivation');
  if (!rows.length) {
    if (!w.has('deprivationFactor')) return d('missing', 'Add the parents and whether the child is deprived');
    return w.str('deprivationFactor') === 'none'
      ? d('fail', 'No deprivation of parental support or care')
      : d('pass', w.str('deprivationFactor'));
  }
  const deprived = rows.filter((r) => r['deprived'] === 'yes');
  if (!deprived.length) return d('fail', 'No parent deprives the child of parental support or care');
  for (const r of deprived) {
    const factor = String(r['factor'] ?? '');
    if (!factor || factor === 'none') return d('missing', 'Select the deprivation factor');
    if (factor === 'absence' && !r['absenceReason']) return d('missing', 'Select the reason for absence');
    if (factor === 'death' && !r['deathOn']) return d('missing', 'Record the date of the parent’s death');
    if (r['absenceReason'] === 'incarceration' && !r['incarceratedOn'])
      return d('missing', 'Record the incarceration date');
  }
  return d(
    'pass',
    `Deprivation criteria met for ${deprived.length} parent${deprived.length > 1 ? 's' : ''}: ${String(deprived[0]!['factor'])}`,
  );
}

/** Income Summary and Assets: the deemed income (increment 160) and the unit's countable assets. */
function incomeAndAssets(f: InitialFacts, p: IveParameters, safeHavenMet: boolean): Criterion[] {
  const w = answers(f.worksheet);
  const inc = (r: string, why: string) =>
    c('income', 'income-summary', 'Income within the AFDC limits', r, why);
  const ast = (r: string, why: string) => c('assets', 'assets', 'Assets within the asset allowance', r, why);
  if (safeHavenMet)
    return [
      inc('pass', 'Safe haven baby: no known household income'),
      ast('pass', 'Safe haven baby: no known household assets'),
    ];
  const out: Criterion[] = [];
  const r = f.income;
  if (r) {
    if (r.unitSize < 1 || r.needStandardCents === null)
      out.push(inc('missing', 'Record the assistance unit of the removal home'));
    else if (r.grossTestMet === false)
      out.push(
        inc(
          'fail',
          `Gross income for the household ${dollars(r.grossIncomeCents)} is greater than the gross income limit ${dollars(r.grossLimitCents ?? 0)} for the AU size`,
        ),
      );
    else if (r.incomeTestMet === false)
      out.push(
        inc(
          'fail',
          `Countable income ${dollars(r.countableIncomeCents)} above the need standard ${dollars(r.needStandardCents)}`,
        ),
      );
    else
      out.push(
        inc(
          'pass',
          `Countable income ${dollars(r.countableIncomeCents)} (deemed ${dollars(r.deemedIncomeCents)}) within the need standard ${dollars(r.needStandardCents)} for ${r.unitSize}`,
        ),
      );
  } else if (w.has('monthlyIncome') && f.legacyMonthlyNeed != null) {
    const income = Number(w.raw['monthlyIncome']);
    out.push(
      income > f.legacyMonthlyNeed
        ? inc('fail', `Income ${income} above the need standard ${f.legacyMonthlyNeed}`)
        : inc('pass', `Income ${income} within the need standard ${f.legacyMonthlyNeed}`),
    );
  } else out.push(inc('missing', 'Record the household (Income Summary)'));

  const limit = p.assetLimit * 100;
  const assets = f.assetsCents ?? (w.has('countableAssets') ? Number(w.raw['countableAssets']) * 100 : null);
  out.push(
    assets === null
      ? ast('missing', 'Record the household’s assets')
      : assets > limit
        ? ast(
            'fail',
            `Market value of assets for the household ${dollars(assets)} is more than the asset allowance ${dollars(limit)}`,
          )
        : ast('pass', `Assets ${dollars(assets)} within the asset allowance ${dollars(limit)}`),
  );
  return out;
}

/** Age and citizenship (inherited from the person; a non-citizen's qualified alien status entered). */
function demographics(f: InitialFacts, p: IveParameters): Criterion[] {
  const w = answers(f.worksheet);
  const age =
    f.ageAtRemoval === null
      ? c('age', 'demographics', 'Age', 'missing', 'Date of birth not recorded')
      : f.ageAtRemoval < p.ageLimit
        ? c('age', 'demographics', 'Age', 'pass', `${f.ageAtRemoval} at removal`)
        : c('age', 'demographics', 'Age', 'fail', `${f.ageAtRemoval} at removal (limit ${p.ageLimit})`);
  const cit = (r: string, why: string) =>
    c('citizenship', 'demographics', 'US citizen or qualified alien', r, why);
  let citizenship: Criterion;
  if (f.usCitizen === 'yes') citizenship = cit('pass', 'US citizen (person profile)');
  else if (w.str('qualifiedAlien') === 'yes') citizenship = cit('pass', 'Qualified alien');
  else if (w.str('qualifiedAlien') === 'no') citizenship = cit('fail', 'Not a US citizen or qualified alien');
  else if (w.has('citizenship'))
    // A worksheet saved before increment 170 (v2).
    citizenship = ['citizen', 'qualified-alien'].includes(w.str('citizenship'))
      ? cit('pass', w.str('citizenship'))
      : cit('fail', 'Not a citizen or qualified alien');
  else
    citizenship = cit(
      'missing',
      'Record "Is a US citizen?" on the person profile, or the qualified alien status',
    );
  return [age, citizenship, ssiCriterion(f.worksheet)];
}

/** SSI/SSA (S3-MX r4): SSI the agency does not suspend to claim IV-E makes the period not reimbursable. */
export function ssiCriterion(worksheet: Readonly<Record<string, unknown>> | null): Criterion {
  const w = answers(worksheet);
  const s = (r: string, why: string) => c('ssi', 'demographics', 'SSI or SSA', r, why);
  if (w.str('ssiReceiving') !== 'yes') return s('pass', 'Not receiving SSI or SSA during the period');
  return w.str('ssiSuspended') === 'yes'
    ? s('pass', 'The agency suspends the SSI payment and claims IV-E')
    : s('fail', 'The child receives SSI or SSA and the agency has not opted to suspend it to claim IV-E');
}

/** Placement reimbursability for the period (FD 11 Placement; S3-MX r3). */
export function placementCriterion(placement: string): Criterion {
  const p = (r: string, why: string) => c('placement', 'placement', 'Placement reimbursable', r, why);
  return placement === 'licensed'
    ? p('pass', 'Licensed provider')
    : placement === 'none'
      ? p('fail', 'No approved placement in the period')
      : p('fail', 'Is Placement Reimbursable? No: the provider is not fully licensed');
}

export function evaluateInitial(f: InitialFacts, p: IveParameters): Criterion[] {
  const met = f.safeHaven && p.safeHavenAfdc !== 'evaluate';
  return [
    ...legalCriteria(f, p),
    ...removalHome(f, p, met),
    ...demographics(f, p),
    ...incomeAndAssets(f, p, met),
    deprivation(f, met),
    placementCriterion(f.placement),
  ];
}
