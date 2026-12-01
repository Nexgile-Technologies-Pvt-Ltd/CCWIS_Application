import type { AfcarsEpisode, AfcarsPermanencyPlan } from '../../casework/casework.api.js';
import type { IcwaAfcarsFacts } from '../../icwa/icwa.api.js';
import type { PersonDemographics, PersonWellbeing } from '../../person/person.api.js';
import { BUILT_ELEMENTS } from './afcars-elements.js';
import type { AfcarsMapper, ElementError } from './afcars-types.js';

export type { AfcarsMapper, ElementError } from './afcars-types.js';
import { icwaElements } from './afcars-icwa.js';
import { type PermanencyExitFacts, permanencyExitElements } from './afcars-exit.js';
import { fosterParentElements } from './afcars-household.js';
import type { ProviderHousehold } from '../../provider/provider.api.js';
import { type ParentFacts, parentElements } from './afcars-parents.js';
import { wellbeingElements } from './afcars-wellbeing.js';
import { arrangementLocation, removalFacts, transferAgency } from './afcars-removal.js';

export interface AfcarsChild {
  readonly childPersonId: string;
  readonly recordNumber: string;
  readonly demographics: PersonDemographics | undefined;
  /** The child's episodes overlapping the period, oldest first. */
  readonly episodes: readonly AfcarsEpisode[];
  readonly plans: readonly AfcarsPermanencyPlan[];
  readonly iveDuringPeriod: boolean;
  /** ICWA facts for (b)(3)–(b)(6) (increment 35). */
  readonly icwa?: IcwaAfcarsFacts | undefined;
  /** Health, education, pregnancy, parenting and prior permanency for (b)(9)–(b)(16) (increment 36). */
  readonly wellbeing?: PersonWellbeing | undefined;
  readonly placedWithChildren?: boolean | undefined;
  /** Parents, rights and TPR petitions for section (c) (increment 37). */
  readonly parentFacts?: Omit<ParentFacts, 'abandoned'> | undefined;
  /** Section (h) facts when the child exits to adoption or guardianship (increment 38). */
  readonly permanencyExit?: PermanencyExitFacts | undefined;
  /** (f)(3): administrative reviews and court review hearings; (f)(4): permanency hearings. */
  readonly reviews: readonly string[];
  readonly permanencyHearings: readonly string[];
  /** (f)(5)–(f)(6): in-person caseworker visits (contact types the mapping names as visits). */
  readonly visits: readonly { on: string; inResidence: boolean }[];
  /** (b)(19)–(b)(21) from recorded sibling relationships; on the last day of the period. */
  readonly siblings: { total: number; inCare: number; together: number };
}

export interface AfcarsContext {
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly map: AfcarsMapper;
  readonly tardyDays: number;
  readonly populationHours: number;
  readonly now: Date;
  /** Provider households by provider id (Q38-1; increment 56). */
  readonly households?: ReadonlyMap<string, ProviderHousehold>;
}

export interface AfcarsRecordValues {
  readonly inPopulation: boolean;
  /** The latest exit is to adoption or guardianship, so section (h) applies. */
  readonly permanencyExit: boolean;
  /** 1355.46(a): the child's 18th birthday was in an earlier report period. */
  readonly exempt: boolean;
  readonly elements: Record<string, unknown>;
  readonly errors: ElementError[];
}

const DAY = 86_400_000;
const day = (d: Date) => d.toISOString().slice(0, 10);
const RACES = [
  'American Indian or Alaska Native',
  'Asian',
  'Black or African American',
  'Native Hawaiian or Other Pacific Islander',
  'White',
  'Unknown',
  'Declined',
];

/** 1355.42(a): in out-of-home care for more than the configured hours in any episode. */
function inPopulation(child: AfcarsChild, ctx: AfcarsContext): boolean {
  return child.episodes.some(
    (e) => ((e.exitAt ?? ctx.now).getTime() - e.removedAt.getTime()) / 3_600_000 > ctx.populationHours,
  );
}

function childElements(child: AfcarsChild, ctx: AfcarsContext, errors: ElementError[]) {
  const d = child.demographics;
  const err = (element: string, kind: ElementError['kind'], message: string) =>
    errors.push({ element, kind, message });
  const firstRemoval = child.episodes[0] ? day(child.episodes[0].removedAt) : null;
  if (!d?.birthDate) err('b.1', 'missing', 'Date of birth is not recorded.');
  else if (firstRemoval && d.birthDate > firstRemoval)
    err('b.1', 'inconsistent', 'Date of birth is after the removal.');
  const sex = d?.sex ? ctx.map('b.2', d.sex) : null;
  if (!d?.sex) err('b.2', 'missing', 'Sex is not recorded.');
  // Q31-3: AFCARS takes male or female only; any other recorded value is reported as missing.
  else if (!sex) err('b.2', 'missing', 'Sex is recorded as unknown; AFCARS needs male or female.');
  const races = (d?.races ?? []).map((r) => ({ code: r, mapped: ctx.map('b.7', r)?.value ?? null }));
  if (races.length === 0) err('b.7', 'missing', 'Race is not recorded.');
  for (const r of races.filter((x) => !x.mapped))
    err('b.7', 'invalid', `Race "${r.code}" has no federal mapping.`);
  const ethnicity = d?.ethnicity ? ctx.map('b.8', d.ethnicity) : null;
  if (!d?.ethnicity) err('b.8', 'missing', 'Hispanic or Latino ethnicity is not recorded.');
  else if (!ethnicity) err('b.8', 'invalid', `Ethnicity "${d.ethnicity}" has no federal mapping.`);
  const marked = new Set(races.map((r) => r.mapped));
  return {
    'b.1': d?.birthDate ?? null,
    'b.2': sex?.value ?? null,
    'b.7': races.length ? Object.fromEntries(RACES.map((r) => [r, marked.has(r) ? 'yes' : 'no'])) : null,
    'b.8': ethnicity?.value ?? null,
    ...icwaElements(child.icwa, err),
    'b.18': child.iveDuringPeriod ? 'yes' : 'no',
    // (b)(19)–(b)(21): a count of 0 leaves the following elements blank.
    'b.19': child.siblings.total,
    'b.20': child.siblings.total ? child.siblings.inCare : null,
    'b.21': child.siblings.total && child.siblings.inCare ? child.siblings.together : null,
  };
}

function episodeElements(e: AfcarsEpisode, ctx: AfcarsContext, errors: ElementError[]) {
  const err = (element: string, kind: ElementError['kind'], message: string) =>
    errors.push({ element, kind, message });
  const tardy = (from: Date, to: Date) => (to.getTime() - from.getTime()) / DAY > ctx.tardyDays;
  if (tardy(e.removedAt, e.recordedAt))
    err(
      'd.2',
      'tardy',
      `The removal of ${day(e.removedAt)} was entered more than ${ctx.tardyDays} days later.`,
    );
  if (e.reasons.length === 0)
    err('d.4', 'missing', `No circumstances recorded for the removal of ${day(e.removedAt)}.`);
  const circumstances: string[] = [];
  for (const r of e.reasons) {
    const mapped = ctx.map('d.4', r);
    if (mapped) circumstances.push(mapped.value);
    else err('d.4', 'invalid', `Circumstance "${r}" has no federal mapping.`);
  }
  const facts = removalFacts(e, ctx.map, err);
  const arrangements = [
    ...e.placements.map((p) => ({
      at: p.startAt,
      mapped: ctx.map('e.setting', p.setting),
      code: p.setting,
      providerId: p.providerId as string | null,
      runaway: false,
      location: p.location,
      jurisdiction: p.jurisdiction,
    })),
    ...e.livingArrangements
      .map((a) => {
        const mapped = ctx.map('e.other', a.type);
        return {
          at: a.startAt,
          mapped,
          code: a.type,
          providerId: null,
          runaway: mapped?.value === 'Runaway',
          location: null,
          jurisdiction: null,
        };
      })
      // Only arrangements the mapping names are living arrangements (respite, for example, is not).
      .filter((a) => a.mapped),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());
  if (arrangements.length === 0)
    err('e.1', 'missing', `No living arrangement for the removal of ${day(e.removedAt)}.`);
  for (const a of arrangements.filter((x) => !x.mapped))
    err('e.3', 'invalid', `Placement setting "${a.code}" has no federal mapping.`);
  const located = arrangements
    .filter((a) => a.mapped)
    .map((a) => ({
      e1: day(a.at),
      e2: a.mapped!.fosterFamilyHome,
      e3: a.mapped!.value,
      ...arrangementLocation(a, ctx.map, err),
      // (e)(7)–(e)(18) for a foster family home (increment 56).
      foster:
        a.mapped!.fosterFamilyHome === 'yes'
          ? fosterParentElements(
              a.providerId ? ctx.households?.get(a.providerId) : undefined,
              day(a.at),
              ctx.map,
              err,
            )
          : null,
    }));
  const exit = e.exitAt
    ? {
        g1: day(e.exitAt),
        g2: e.exitRecordedAt ? day(e.exitRecordedAt) : null,
        g3: e.exitReason ? (ctx.map('g.3', e.exitReason)?.value ?? null) : null,
      }
    : { g1: null, g2: null, g3: 'Not applicable' };
  const g4 = e.exitAt ? transferAgency(e, ctx.map, err) : null;
  if (e.exitAt) {
    if (e.exitAt < e.removedAt) err('g.1', 'inconsistent', 'The exit is before the removal.');
    if (!e.exitRecordedAt)
      err('g.2', 'missing', `The entry date of the exit of ${day(e.exitAt)} is not known.`);
    else if (tardy(e.exitAt, e.exitRecordedAt))
      err('g.2', 'tardy', `The exit of ${day(e.exitAt)} was entered more than ${ctx.tardyDays} days later.`);
    if (!e.exitReason) err('g.3', 'missing', 'The exit has no reason.');
    else if (!exit.g3) err('g.3', 'invalid', `Exit reason "${e.exitReason}" has no federal mapping.`);
  }
  return {
    removal: {
      d1: day(e.removedAt),
      d2: day(e.recordedAt),
      d3: facts.d3,
      d4: circumstances,
      d5: facts.d5,
      d6: facts.d6,
    },
    livingArrangements: located,
    exit: { ...exit, g4 },
  };
}

/** (f)(3)–(f)(6): dates from the first removal reported to the end of the period, oldest first. */
function historyElements(child: AfcarsChild, ctx: AfcarsContext) {
  const first = child.episodes[0] ? day(child.episodes[0].removedAt) : ctx.periodEnd;
  const within = (d: string) => d >= first && d <= ctx.periodEnd;
  return {
    'f.3': child.reviews.filter(within),
    'f.4': child.permanencyHearings.filter(within),
    visits: child.visits
      .filter((v) => within(v.on))
      .map((v) => ({ f5: v.on, f6: v.inResidence ? "Child's residence" : 'Other location' })),
  };
}

/** The out-of-home care record of one child (1355.44) with its data quality errors (1355.46(b)). */
export function deriveAfcarsRecord(child: AfcarsChild, ctx: AfcarsContext): AfcarsRecordValues {
  const errors: ElementError[] = [];
  const birth = child.demographics?.birthDate ?? null;
  const eighteenth = birth ? `${Number(birth.slice(0, 4)) + 18}${birth.slice(4)}` : null;
  const childValues = childElements(child, ctx, errors);
  const parentValues = parentElements(
    {
      parents: child.parentFacts?.parents ?? [],
      rights: child.parentFacts?.rights ?? [],
      petitions: child.parentFacts?.petitions ?? [],
      abandoned: child.episodes.some((e) => e.reasons.includes('abandonment')),
    },
    ctx.map,
    (element, kind, message) => errors.push({ element, kind, message }),
  );
  const last = child.episodes.at(-1);
  const exitedOn = last?.exitAt ? day(last.exitAt) : null;
  const wellbeing = wellbeingElements(
    child.wellbeing,
    {
      episodeStart: last ? day(last.removedAt) : ctx.periodStart,
      asOf: exitedOn && exitedOn < ctx.periodEnd ? exitedOn : ctx.periodEnd,
      periodEnd: ctx.periodEnd,
      placedWithChildren: child.placedWithChildren ?? false,
    },
    ctx.map,
    (element, kind, message) => errors.push({ element, kind, message }),
  );
  const latestExit = child.episodes.at(-1)?.exitReason;
  const g3 = latestExit ? ctx.map('g.3', latestExit)?.value : undefined;
  const exitKind = g3 === 'Adoption' ? 'adoption' : g3 === 'Guardianship' ? 'guardianship' : null;
  const episodes = child.episodes.map((e) => episodeElements(e, ctx, errors));
  const plans = child.plans.map((p) => {
    const mapped = ctx.map('f.1', p.primaryGoal);
    if (!mapped)
      errors.push({
        element: 'f.1',
        kind: 'invalid',
        message: `Permanency goal "${p.primaryGoal}" has no federal mapping.`,
      });
    return { f1: mapped?.value ?? null, f2: p.goalSetOn };
  });
  return {
    inPopulation: inPopulation(child, ctx),
    permanencyExit: exitKind !== null,
    exempt: eighteenth !== null && eighteenth < ctx.periodStart,
    elements: {
      'a.2': ctx.periodEnd.slice(0, 7),
      'a.4': child.recordNumber,
      ...childValues,
      ...wellbeing,
      ...parentValues,
      d: episodes.map((e) => e.removal),
      e: episodes.flatMap((e) => e.livingArrangements),
      f: plans.length ? plans : [{ f1: 'Permanency plan not established', f2: null }],
      ...historyElements(child, ctx),
      g: episodes.map((e) => e.exit),
      ...(exitKind
        ? permanencyExitElements(
            exitKind,
            child.permanencyExit ?? { agreements: [], siblings: { total: 0, together: 0 } },
            ctx.map,
            (element, kind, message) => errors.push({ element, kind, message }),
          )
        : {}),
    },
    errors,
  };
}

export interface ElementSummary {
  readonly element: string;
  readonly cite: string;
  readonly label: string;
  readonly applicable: number;
  readonly inError: number;
  readonly percent: number;
  readonly withinThreshold: boolean;
}

/**
 * Per element: records in error over applicable records (1355.46(e)(2)), against the configured
 * threshold (1355.46(d)(1)). Exempt records are left out (1355.46(a)).
 */
export function summarise(
  records: readonly {
    exempt: boolean;
    hasExit: boolean;
    permanencyExit: boolean;
    errors: readonly ElementError[];
  }[],
  thresholdPercent: number,
): ElementSummary[] {
  const counted = records.filter((r) => !r.exempt);
  return BUILT_ELEMENTS.map((el) => {
    const applicable = counted.filter((r) =>
      el.onlyWhen === 'exit' ? r.hasExit : el.onlyWhen === 'permanency-exit' ? r.permanencyExit : true,
    );
    const inError = applicable.filter((r) => r.errors.some((e) => e.element === el.key)).length;
    const percent = applicable.length ? Math.round((inError / applicable.length) * 1000) / 10 : 0;
    return {
      element: el.key,
      cite: el.cite,
      label: el.label,
      applicable: applicable.length,
      inError,
      percent,
      withinThreshold: percent <= thresholdPercent,
    };
  });
}
