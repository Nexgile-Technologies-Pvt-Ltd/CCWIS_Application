import type { DisabilityDetail, RemovalCjams, RemovalView } from '../../core/api/ccwis-api';
import { DEFAULT_REMOVAL_TYPE } from './removal-workspace';

/**
 * Increment 242 (spec part B, B4; OOH-18 to OOH-22): the Child Removal form's model and its pure
 * rules (defaults, the required fields, the request body), kept out of the component so they can be
 * unit tested. Every list and every message the form shows is a code table; the one rule that
 * depends on an answer (the reason for not making efforts) comes from the server's decision table
 * as `effortsAskingReason` on the case view.
 */
export type Toggle = 'applies' | 'does-not-apply';
export type Ynu = '' | 'yes' | 'no' | 'unknown';
type YesNo = '' | 'yes' | 'no';

export interface RemovalFormModel {
  removedOn: string;
  removedTime: string;
  manner: string;
  environmentAtRemoval: string;
  caretakerStructure: string;
  placedOnEntry: string;
  /** Every circumstance: Does not Apply until changed (B4). */
  answers: Record<string, Toggle>;
  primaryCaregiverPersonId: string;
  primaryAddress: string;
  primaryAddressVerified: YesNo;
  childAddressSameAsPrimary: YesNo;
  physicalAddress: string;
  physicalAddressVerified: boolean;
  secondaryCaregiverPersonId: string;
  secondaryAddress: string;
  secondaryAddressVerified: boolean;
  factors: string;
  made: string[];
  reasonNotMade: string;
  /** The narrative (the API's `circumstances`). */
  circumstances: string;
  justification: string;
  noUnsafeReason: string;
  diagnosed: string;
  conditions: Record<string, Ynu>;
  details: Record<string, DisabilityDetail>;
  shelterCompleted: YesNo;
  shelterCompletedBy: string;
}

/** The form's sub-sections (B4): Removal / Shelter Authorization / Audit Log. */
export type RemovalSubTab = 'removal' | 'shelter' | 'audit';
export const REMOVAL_SUB_TABS: readonly (readonly [RemovalSubTab, string])[] = [
  ['removal', 'Removal'],
  ['shelter', 'Shelter Authorization'],
  ['audit', 'Audit Log'],
];

/** A required field left empty: its label, the sub-section it is on and the element to focus. */
export interface MissingField {
  readonly id: string;
  readonly label: string;
  readonly tab: RemovalSubTab;
}

export const SELECT_DISABILITY = 'select-disability';
export const NONE_APPLY = 'none-apply';

const pad = (n: number) => String(n).padStart(2, '0');
export function localParts(iso?: string): { on: string; time: string } {
  const d = iso ? new Date(iso) : new Date(Date.now());
  return {
    on: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  };
}

/** Every circumstance answered Does not Apply (B4's default), keeping the answers already given. */
export function withDefaultAnswers(
  keys: readonly string[],
  given: Readonly<Record<string, Toggle>> = {},
): Record<string, Toggle> {
  return Object.fromEntries(keys.map((k) => [k, given[k] ?? 'does-not-apply']));
}

export function blankForm(): RemovalFormModel {
  const now = localParts();
  return {
    removedOn: now.on,
    removedTime: now.time,
    manner: DEFAULT_REMOVAL_TYPE,
    environmentAtRemoval: '',
    caretakerStructure: '',
    placedOnEntry: '',
    answers: {},
    primaryCaregiverPersonId: '',
    primaryAddress: '',
    primaryAddressVerified: '',
    childAddressSameAsPrimary: '',
    physicalAddress: '',
    physicalAddressVerified: false,
    secondaryCaregiverPersonId: '',
    secondaryAddress: '',
    secondaryAddressVerified: false,
    factors: '',
    made: [],
    reasonNotMade: '',
    circumstances: '',
    justification: '',
    noUnsafeReason: '',
    diagnosed: '',
    conditions: {},
    details: {},
    shelterCompleted: '',
    shelterCompletedBy: '',
  };
}

/** A diagnosed answer recorded before B4 (yes / no / unknown) as the B4 answer. */
export function diagnosedAnswer(value: string | null | undefined): string {
  if (!value) return '';
  if (value === 'yes') return SELECT_DISABILITY;
  return ['no', 'unknown'].includes(value) ? '' : value;
}

/** The form for a removal being changed. `factorLabel` turns an earlier coded factor into text. */
export function formFromRemoval(r: RemovalView, factorLabel: (key: string) => string): RemovalFormModel {
  const at = localParts(r.removedAt);
  const from = r.removedFrom ?? {};
  const answers: Record<string, Toggle> = { ...(r.circumstanceAnswers ?? {}) };
  if (!r.circumstanceAnswers || Object.keys(r.circumstanceAnswers).length === 0)
    for (const k of r.reasons) answers[k] = 'applies';
  const e = r.efforts ?? {};
  return {
    ...blankForm(),
    removedOn: at.on,
    removedTime: at.time,
    manner: r.manner,
    environmentAtRemoval: r.environmentAtRemoval ?? '',
    caretakerStructure: r.caretakerStructure ?? '',
    placedOnEntry: r.placedOnEntry ?? '',
    answers,
    primaryCaregiverPersonId: from.primaryCaregiverPersonId ?? '',
    primaryAddress: from.primaryAddress ?? '',
    primaryAddressVerified:
      from.primaryAddressVerified === undefined ? '' : from.primaryAddressVerified ? 'yes' : 'no',
    childAddressSameAsPrimary: from.childAddressSameAsPrimary ?? '',
    physicalAddress: from.physicalAddress ?? '',
    physicalAddressVerified: from.physicalAddressVerified ?? false,
    secondaryCaregiverPersonId: from.secondaryCaregiverPersonId ?? '',
    secondaryAddress: from.secondaryAddress ?? '',
    secondaryAddressVerified: from.secondaryAddressVerified ?? false,
    factors: e.factors ?? (e.factor ? factorLabel(e.factor) : ''),
    made: e.made ?? (e.reasonableEfforts ? [e.reasonableEfforts] : []),
    reasonNotMade: e.reasonNotMade ?? '',
    circumstances: r.circumstances,
    justification: r.justification ?? '',
    noUnsafeReason: r.noUnsafeReason ?? '',
    diagnosed: diagnosedAnswer(r.disability?.diagnosed),
    conditions: { ...(r.disability?.conditions ?? {}) },
    details: structuredClone(r.disability?.details ?? {}),
    shelterCompleted: r.shelterAuthorization?.completed ?? '',
    shelterCompletedBy: r.shelterAuthorization?.completedBy ?? '',
  };
}

/** Whether a chosen efforts answer asks "Reason for not making reasonable efforts*". */
export const reasonAsked = (made: readonly string[], asking: readonly string[]): boolean =>
  made.some((m) => asking.includes(m));

/** Every condition key answered Yes. */
export const yesConditions = (f: RemovalFormModel): string[] =>
  Object.entries(f.conditions)
    .filter(([, a]) => a === 'yes')
    .map(([k]) => k);

/**
 * The disability band's own required answers (B4): the diagnosed question, and with Select
 * Disability every item ("Please answer all the questions below."), with the start or diagnosis
 * date of each item answered Yes (or marked unknown).
 */
export function missingDisability(f: RemovalFormModel, conditionKeys: readonly string[]): MissingField[] {
  const out: MissingField[] = [];
  if (!f.diagnosed)
    out.push({
      id: 'rf-dx-first',
      label: 'Does the child have a health, behavioral, or mental health condition diagnosed?',
      tab: 'removal',
    });
  if (f.diagnosed === SELECT_DISABILITY) {
    const first = conditionKeys.find((k) => !f.conditions[k]);
    if (first) out.push({ id: `dc-${first}-yes`, label: 'Answer every disability question', tab: 'removal' });
  }
  for (const k of yesConditions(f)) {
    const d = f.details[k];
    if (!d?.startOn && !d?.startDateUnknown)
      out.push({ id: `dd-${k}`, label: 'Start or diagnosis date', tab: 'removal' });
  }
  return out;
}

/** What the removal still needs before it can be saved (B4's starred fields and the API's rules). */
export function missingFields(
  f: RemovalFormModel,
  ctx: {
    readonly childCount: number;
    readonly asking: readonly string[];
    readonly conditionKeys: readonly string[];
    /** A chosen child has no unsafe safety decision, so the reason there is none is asked. */
    readonly needsNoUnsafeReason: boolean;
  },
): MissingField[] {
  const out: MissingField[] = [];
  const need = (ok: boolean, id: string, label: string, tab: RemovalSubTab = 'removal') => {
    if (!ok) out.push({ id, label, tab });
  };
  need(ctx.childCount > 0, 'rf-children', 'Tick the children to remove');
  need(!!f.manner, 'rf-manner-first', 'Removal Type');
  need(!!f.removedOn, 'rf-on', 'Removal Date');
  need(!!f.removedTime, 'rf-time', 'Removal Time');
  need(!!f.placedOnEntry, 'rf-entry', 'Where is the child going to be placed on entry?');
  need(
    Object.values(f.answers).includes('applies'),
    'rf-circumstances',
    'Circumstances At Removal (at least one Applies)',
  );
  need(!!f.primaryAddress.trim(), 'rf-pa', 'Address of Primary Caregiver');
  need(!!f.primaryAddressVerified, 'rf-pav-yes', 'Address Verified');
  need(f.made.length > 0, 'rf-efforts', 'Reasonable efforts made to prevent child removal');
  if (reasonAsked(f.made, ctx.asking))
    need(!!f.reasonNotMade, 'rf-rn', 'Reason for not making reasonable efforts');
  need(f.circumstances.trim().length >= 10, 'rf-na', 'Narrative (at least 10 characters)');
  if (ctx.needsNoUnsafeReason)
    need(!!f.noUnsafeReason.trim(), 'rf-nu', 'Why there is no unsafe safety decision for this child');
  out.push(...missingDisability(f, ctx.conditionKeys));
  need(!!f.shelterCompleted, 'rf-sh-yes', 'Shelter Authorization completed?', 'shelter');
  if (f.shelterCompleted === 'yes') need(!!f.shelterCompletedBy, 'rf-shb-first', 'Completed by', 'shelter');
  return out;
}

const clean = (d: DisabilityDetail): DisabilityDetail =>
  Object.fromEntries(
    Object.entries(d).filter(([, v]) => v !== '' && v !== undefined && v !== null),
  ) as unknown as DisabilityDetail;

/** The request body (one child is added per call by the component). */
export function removalBody(f: RemovalFormModel, asking: readonly string[]): Record<string, unknown> {
  const cjams: RemovalCjams = {
    circumstanceAnswers: { ...f.answers },
    removedFrom: {
      ...(f.primaryCaregiverPersonId ? { primaryCaregiverPersonId: f.primaryCaregiverPersonId } : {}),
      primaryAddress: f.primaryAddress.trim(),
      primaryAddressVerified: f.primaryAddressVerified === 'yes',
      ...(f.childAddressSameAsPrimary ? { childAddressSameAsPrimary: f.childAddressSameAsPrimary } : {}),
      ...(f.secondaryCaregiverPersonId ? { secondaryCaregiverPersonId: f.secondaryCaregiverPersonId } : {}),
      secondaryAddress: f.secondaryAddress.trim(),
      secondaryAddressVerified: f.secondaryAddressVerified,
      // Only asked when the child's home is not the primary caregiver's (B4).
      physicalAddress: f.childAddressSameAsPrimary === 'no' ? f.physicalAddress.trim() : '',
      physicalAddressVerified: f.childAddressSameAsPrimary === 'no' && f.physicalAddressVerified,
    },
    efforts: {
      ...(f.factors.trim() ? { factors: f.factors.trim() } : {}),
      made: [...f.made],
      ...(reasonAsked(f.made, asking) && f.reasonNotMade ? { reasonNotMade: f.reasonNotMade } : {}),
    },
    disability: {
      ...(f.diagnosed ? { diagnosed: f.diagnosed } : {}),
      conditions: Object.fromEntries(
        Object.entries(f.conditions).filter(([, a]) => !!a) as [string, 'yes' | 'no' | 'unknown'][],
      ),
      details: Object.fromEntries(
        yesConditions(f).map((k) => [k, clean(f.details[k] ?? { status: 'existing' })]),
      ),
    },
  };
  return {
    removedAt: new Date(`${f.removedOn}T${f.removedTime}`).toISOString(),
    manner: f.manner,
    circumstances: f.circumstances,
    ...(f.environmentAtRemoval ? { environmentAtRemoval: f.environmentAtRemoval } : {}),
    ...(f.placedOnEntry ? { placedOnEntry: f.placedOnEntry } : {}),
    ...(f.justification.trim() ? { justification: f.justification } : {}),
    ...(f.caretakerStructure ? { caretakerStructure: f.caretakerStructure } : {}),
    ...(f.noUnsafeReason.trim() ? { noUnsafeReason: f.noUnsafeReason } : {}),
    ...(f.shelterCompleted
      ? {
          shelterAuthorization: {
            completed: f.shelterCompleted,
            ...(f.shelterCompleted === 'yes' && f.shelterCompletedBy
              ? { completedBy: f.shelterCompletedBy }
              : {}),
          },
        }
      : {}),
    ...cjams,
  };
}

/** The band's Save body (B4): the answers, and when and by whom each Yes was diagnosed. */
export function disabilityBody(f: RemovalFormModel) {
  return {
    diagnosed: f.diagnosed || null,
    conditions: Object.fromEntries(Object.entries(f.conditions).filter(([, a]) => !!a)),
    details: Object.fromEntries(
      yesConditions(f).map((k) => {
        const d = f.details[k];
        return [
          k,
          {
            ...(d?.startOn ? { startOn: d.startOn } : {}),
            ...(d?.endOn ? { endOn: d.endOn } : {}),
            ...(d?.evaluator?.trim() ? { evaluator: d.evaluator.trim() } : {}),
          },
        ];
      }),
    ),
  };
}

/** "None apply": every item No (after the confirmation when any was Yes or Unknown). */
export function resetToNo(f: RemovalFormModel, conditionKeys: readonly string[]): void {
  f.conditions = Object.fromEntries(conditionKeys.map((k) => [k, 'no' as const]));
  f.details = {};
}

/** The confirmation is asked only when an item is Yes or Unknown (the text names them). */
export const resetNeedsConfirm = (f: RemovalFormModel): boolean =>
  Object.values(f.conditions).some((a) => a === 'yes' || a === 'unknown');
