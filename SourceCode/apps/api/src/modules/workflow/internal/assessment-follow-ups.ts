import { eventName } from '@ccwis/contracts';
import { type FormDefinition, type FormResponse, formFacts, manualChoice } from '@ccwis/engine-forms';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { resolveForm } from './assessment-results.js';
import { followUpsDone } from './follow-up-items.js';

type Reader = Parameters<typeof resolveForm>[1];

/** The code table of a decision field that names a follow-up (its `none` value raises nothing). */
export const FOLLOW_UP_TABLE = 'assessment-follow-up';
/**
 * Increments 209–210: the code table of a decision field whose follow-up is raised when the record
 * is SAVED (not on approval): the meeting referral's Placement Request, the placement notice's
 * out-of-home safety assessment on an entry.
 */
export const SAVE_FOLLOW_UP_TABLE = 'assessment-save-follow-up';

/**
 * Increment 211b: an approved assessment whose form decides a follow-up (the reassessment's planned
 * Close: "in-home safety assessment required"). Consumers (increment 205's follow-up triggers, the
 * work inbox) read it from the outbox. Payload: assessmentId, template, followUp, recordType,
 * recordId; increment 210: `dueOn` when the decision table names the answer holding the days.
 */
export const ASSESSMENT_FOLLOW_UP_EVENT = eventName('workflow', 'AssessmentFollowUp', 'Raised');

export interface FollowUp {
  readonly followUp: string;
  /** Increment 210: the day it is due (today plus the answer `dueDaysAnswer` names), if any. */
  readonly dueOn?: string;
}

/**
 * The follow-ups an assessment's answers raise: each decision field of the form whose options are
 * the follow-up code table, worked out with its decision table (rules are data), except `none`.
 * Increment 210: the table's optional output `dueDaysAnswer` names the answer holding a number of
 * days (the home health report's "No. of Days For Reassess"); the follow-up is due that many days
 * after today.
 */
export async function assessmentFollowUps(
  tx: Tx,
  defs: Reader,
  definition: FormDefinition,
  answers: FormResponse,
  table: string = FOLLOW_UP_TABLE,
): Promise<FollowUp[]> {
  const fields = definition.sections
    .flatMap((s) => s.fields)
    .filter((f) => f.type === 'decision' && f.codeTable === table && f.decision);
  if (!fields.length) return [];
  const resolved = await resolveForm(tx, defs, definition);
  const facts = formFacts(resolved, answers);
  const out: FollowUp[] = [];
  for (const f of fields) {
    const row = (await defs.decide(tx, f.decision!.table, facts)).outputs[0] ?? {};
    const value = manualChoice(f, answers) ?? row[f.decision!.output];
    if (typeof value !== 'string' || !value || value === 'none') continue;
    const days = Number(answers[String(row['dueDaysAnswer'] ?? '')] ?? Number.NaN);
    out.push(
      Number.isFinite(days) && days > 0
        ? { followUp: value, dueOn: addDays(tx.now, days) }
        : { followUp: value },
    );
  }
  return out;
}

const addDays = (now: Date, days: number) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + days))
    .toISOString()
    .slice(0, 10);

interface Raise {
  readonly definition: FormDefinition;
  readonly answers: FormResponse;
  readonly assessmentId: string;
  readonly template: string;
  readonly recordType: string;
  readonly recordId: string;
}

async function raise(tx: Tx, input: Raise, followUps: readonly FollowUp[]): Promise<void> {
  for (const f of followUps)
    await tx.publish({
      name: ASSESSMENT_FOLLOW_UP_EVENT,
      aggregateId: input.recordId,
      payload: {
        assessmentId: input.assessmentId,
        template: input.template,
        followUp: f.followUp,
        ...(f.dueOn ? { dueOn: f.dueOn } : {}),
        recordType: input.recordType,
        recordId: input.recordId,
      },
    });
  if (followUps.length)
    await tx.audit({
      action: 'workflow.assessment-follow-up-raised',
      entityType: input.recordType,
      entityId: input.recordId,
      after: { assessmentId: input.assessmentId, template: input.template, followUps },
    });
}

/** Publishes one outbox fact per follow-up of an approved assessment, and audits them on the record. */
export async function publishFollowUps(tx: Tx, defs: Reader, input: Raise): Promise<string[]> {
  // Increment 205: first the follow-ups this approval fulfils (not the ones it raises below).
  await followUpsDone(tx, defs, { ...input, status: 'approved' });
  const followUps = await assessmentFollowUps(tx, defs, input.definition, input.answers);
  await raise(tx, input, followUps);
  return followUps.map((f) => f.followUp);
}

/**
 * Increments 209–210: the follow-ups raised when an assessment is saved (a draft step or a
 * submission): each save follow-up the new answers decide that the answers saved before did not
 * (`previous`, empty for a new record), so saving the same answers again raises nothing twice.
 */
export async function publishSaveFollowUps(
  tx: Tx,
  defs: Reader,
  input: Raise & { readonly previous: FormResponse | null; readonly status?: string },
): Promise<string[]> {
  // Increment 205: a save (or a completion) of a follow-up assessment marks its due item done.
  await followUpsDone(tx, defs, { ...input, status: input.status ?? 'draft' });
  const now = await assessmentFollowUps(tx, defs, input.definition, input.answers, SAVE_FOLLOW_UP_TABLE);
  if (!now.length) return [];
  const before = input.previous
    ? (await assessmentFollowUps(tx, defs, input.definition, input.previous, SAVE_FOLLOW_UP_TABLE)).map(
        (f) => f.followUp,
      )
    : [];
  const fresh = now.filter((f) => !before.includes(f.followUp));
  await raise(tx, input, fresh);
  return fresh.map((f) => f.followUp);
}

/** Increment 205 (A-19): a follow-up raised by a person record on a case (no assessment raised it). */
export interface PersonFollowUp {
  readonly followUp: string;
  readonly recordType: string;
  readonly recordId: string;
  readonly personId: string;
  /** What on the person raised it, e.g. `person.health:<record id>`. */
  readonly source: string;
}

/**
 * Publishes the same fact for a person-raised follow-up (behavioural health → the CANS reminder):
 * `assessmentId` and `template` are null; `personId` and `source` say what raised it.
 */
export async function publishPersonFollowUp(tx: Tx, input: PersonFollowUp): Promise<void> {
  if (!input.followUp || input.followUp === 'none') return;
  await tx.publish({
    name: ASSESSMENT_FOLLOW_UP_EVENT,
    aggregateId: input.recordId,
    payload: { assessmentId: null, template: null, ...input },
  });
  await tx.audit({
    action: 'workflow.assessment-follow-up-raised',
    entityType: input.recordType,
    entityId: input.recordId,
    after: { followUps: [{ followUp: input.followUp }], personId: input.personId, source: input.source },
  });
}
