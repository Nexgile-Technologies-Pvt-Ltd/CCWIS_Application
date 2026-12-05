import type { Sql } from '@/core/db/driver';
import * as brief from '@/core/db/repos/briefcase';
import * as outbox from '@/core/db/repos/outbox';
import { getMeta } from '@/core/db/repos/meta';
import type { BriefcaseCase, CaseKind, CasePerson, ReferenceTable } from '@/core/api/types';
import { codeTables, normaliseResponse, type ErrorDetail, type FormDefinition, type FormResponse } from '@/core/shared';
import { toZonedIso } from '@/core/util/time';
import { newId, nowIso, type ServiceContext } from '@/services/context';
import type { BriefcaseAssessment, CatalogueFields, FormsCaseFields } from '../types';
import * as repo from './repo';
import {
  MESSAGES,
  agencyNow,
  assessmentChildren,
  assessmentContext,
  catalogueOf,
  checkAnswers,
  coveredChildren,
  createBody,
  initialAnswers,
  optionLists,
  reviseBody,
  sameAnswers,
  sendBody,
  startableTemplates,
  templateTable,
  type FormContext,
  type OptionLists,
} from './rules';

/**
 * Assessment services (MOB-FORM-01, MOB-FORM-02; Spec, tech §6.3 `assessment.save`,
 * `assessment.submit`; C16). One function per worker action; each writes the assessment and its
 * outbox commands in one local transaction. Nothing is sent from here: the sync engine sends.
 *
 * - A new assessment is kept on the device until the worker saves it to CCWIS or submits it. The first
 *   command is CCWIS's create with the device-made id (C16): a draft, or (submit) sent at once.
 * - An assessment CCWIS holds (a draft or a returned one, downloaded in the briefcase) is changed with
 *   the revise route (If-Match = the version the device had) and sent with the submit route.
 * - A command that never left the device is replaced when the worker saves again; a refused one is
 *   kept, superseded by the new command (Spec, tech §6.5).
 */

export type SendFailure = 'invalid' | 'read-only' | 'in-flight' | 'conflict';
export type SendResult = { ok: true; commandIds: string[] } | { ok: false; reason: SendFailure; errors: ErrorDetail[] };

/** Shown while a command for the assessment may already be with CCWIS (its answer has not arrived). */
export const IN_FLIGHT_MESSAGE = 'This assessment is still being sent to CCWIS. Try again when it has synced.';
/** After a 409 the worker chooses: their changes on CCWIS's newer version, or CCWIS's copy. */
export const CONFLICT_MESSAGE = 'Someone else changed this assessment. Reload it.';

// ----- reading -----------------------------------------------------------------------------------

async function caseOf(db: Sql, kind: CaseKind, caseId: string): Promise<BriefcaseCase> {
  const c = await brief.getCase(db, kind, caseId);
  if (!c) throw new Error('CASE_NOT_ON_DEVICE');
  return c.data;
}

function briefcaseItems(c: BriefcaseCase): readonly BriefcaseAssessment[] {
  return (c as BriefcaseCase & FormsCaseFields).assessments ?? [];
}

async function tables(db: Sql, keys: readonly string[]): Promise<ReferenceTable[]> {
  const out: ReferenceTable[] = [];
  for (const k of new Set(keys)) {
    const t = await brief.getRefData(db, k);
    if (t) out.push(t);
  }
  return out;
}

async function labeller(db: Sql, keys: readonly string[]): Promise<(table: string, key: string) => string> {
  const ts = await tables(db, keys);
  return (table, key) => ts.find((t) => t.key === table)?.values.find((v) => v.key === key)?.label ?? key;
}

async function openCommands(db: Sql, id: string): Promise<outbox.OutboxItem[]> {
  return (await outbox.listForRecord(db, id)).filter((i) => i.state === 'queued' || i.state === 'sending' || i.state === 'attention');
}

/** A submission cannot reach CCWIS once the save it requires has been replaced. */
function submissionsWithSupersededSave(items: readonly outbox.OutboxItem[]): outbox.OutboxItem[] {
  const superseded = new Set(items.filter((i) => i.type === 'assessment.save' && i.state === 'superseded').map((i) => i.commandId));
  return items.filter((i) => i.type === 'assessment.submit' && i.state === 'queued' && i.dependsOn.some((id) => superseded.has(id)));
}

async function supersedeBlockedSubmissions(tx: Sql, id: string, now: string): Promise<boolean> {
  const blocked = submissionsWithSupersededSave(await outbox.listForRecord(tx, id));
  for (const item of blocked) await outbox.markSuperseded(tx, item.commandId, now);
  return blocked.length > 0;
}

/** A submit waiting to send: the submit route, or a create that sends at once (no `draft`). */
function isSubmit(i: outbox.OutboxItem): boolean {
  if (i.type === 'assessment.submit') return true;
  return i.type === 'assessment.save' && i.baseVersion === null && (i.payload as { draft?: boolean } | null)?.draft !== true;
}

/** Possibly already with CCWIS: being sent, or sent once without an answer (its response may be lost). */
function maybeSent(i: outbox.OutboxItem): boolean {
  return i.state === 'sending' || (i.state === 'queued' && i.correlationId !== null);
}

export type DisplayStatus = 'draft' | 'sending' | 'attention' | 'submitted' | 'returned' | 'approved' | 'completed';

export interface AssessmentListItem {
  id: string;
  caseKind: CaseKind;
  caseId: string;
  template: string | null;
  formKey: string;
  label: string;
  status: DisplayStatus;
  serverStatus: repo.ServerStatus | null;
  /** On the device only: CCWIS does not hold it yet. */
  deviceOnly: boolean;
  editable: boolean;
  result: string | null;
  decisionNote: string | null;
  errors: ErrorDetail[] | null;
  updatedAt: string;
}

function display(rec: Pick<repo.AssessmentRecord, 'state' | 'serverStatus'>, open: readonly outbox.OutboxItem[]): DisplayStatus {
  if (rec.state === 'attention' || open.some((i) => i.state === 'attention')) return 'attention';
  if (open.some((i) => i.state === 'queued' || i.state === 'sending')) return 'sending';
  if (rec.state === 'draft') return rec.serverStatus === 'returned' ? 'returned' : 'draft';
  return (rec.serverStatus ?? 'draft') as DisplayStatus;
}

function editableNow(rec: Pick<repo.AssessmentRecord, 'serverStatus'>, open: readonly outbox.OutboxItem[]): boolean {
  if (rec.serverStatus && rec.serverStatus !== 'draft' && rec.serverStatus !== 'returned') return false;
  return !open.some((i) => i.state !== 'attention' && isSubmit(i));
}

/**
 * MOB-FORM-01, MOB-BRF-03: a case's assessments: those in progress in CCWIS (from the briefcase) and
 * those on the device, newest first. The device's copy wins while it holds unsent work.
 */
export async function listCaseAssessments(ctx: ServiceContext, kind: CaseKind, caseId: string): Promise<AssessmentListItem[]> {
  const c = await caseOf(ctx.db, kind, caseId);
  const local = new Map((await repo.listAssessments(ctx.db, kind, caseId)).map((r) => [r.id, r]));
  const out: AssessmentListItem[] = [];
  for (const p of briefcaseItems(c)) {
    const rec = local.get(p.id);
    local.delete(p.id);
    const open = rec ? await openCommands(ctx.db, rec.id) : [];
    if (rec && (rec.state !== 'synced' || open.length || (rec.serverVersion ?? -1) >= p.version)) {
      out.push(item(rec, open));
      continue;
    }
    const serverStatus = p.status as repo.ServerStatus;
    out.push({
      id: p.id,
      caseKind: kind,
      caseId,
      template: p.template ?? null,
      formKey: p.formKey,
      label: p.label,
      status: (serverStatus ?? 'draft') as DisplayStatus,
      serverStatus,
      deviceOnly: false,
      editable: serverStatus === 'draft' || serverStatus === 'returned',
      result: p.result ?? null,
      decisionNote: p.decisionNote ?? null,
      errors: null,
      updatedAt: p.updatedAt,
    });
  }
  for (const rec of local.values()) out.push(item(rec, await openCommands(ctx.db, rec.id)));
  return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

function item(rec: repo.AssessmentRecord, open: readonly outbox.OutboxItem[]): AssessmentListItem {
  return {
    id: rec.id,
    caseKind: rec.caseKind,
    caseId: rec.caseId,
    template: rec.template,
    formKey: rec.formKey,
    label: rec.label,
    status: display(rec, open),
    serverStatus: rec.serverStatus,
    deviceOnly: rec.serverVersion === null,
    editable: editableNow(rec, open),
    result: rec.result,
    decisionNote: rec.decisionNote,
    errors: rec.errors,
    updatedAt: rec.updatedAt,
  };
}

/** The templates the worker can start on this case, with their labels (assessment-lifecycle.ts startable). */
export async function startableOn(
  ctx: ServiceContext,
  kind: CaseKind,
  caseId: string,
): Promise<(CatalogueFields & { label: string; formOnDevice: boolean })[]> {
  const c = await caseOf(ctx.db, kind, caseId);
  const label = await labeller(ctx.db, [templateTable(kind)]);
  const out = [];
  for (const t of startableTemplates(c))
    out.push({ ...t, label: label(templateTable(kind), t.template), formOnDevice: !!(await brief.getForm(ctx.db, t.form)) });
  return out;
}

/** Everything a screen needs to show and fill in one assessment. */
export interface OpenAssessment {
  record: repo.AssessmentRecord;
  definition: FormDefinition;
  context: FormContext;
  lists: OptionLists;
  /** People the per-child picker offers (assessment-people.ts `case.children`). */
  children: string[];
  perChild: boolean;
  editable: boolean;
  status: DisplayStatus;
  /** The last refused command's reason (conflict, rejected, access-lost...), when it needs the worker. */
  attentionReason: string | null;
  /** Each option list with its labels: code tables on the device and the case's people by name. */
  options: Readonly<Record<string, readonly { key: string; label: string }[]>>;
  /** The catalogue row: a template that needs no approval is completed on submit. */
  noApproval: boolean;
}

const personLabel = (p: CasePerson) => (p.person ? `${p.person.givenName} ${p.person.familyName}` : 'Unknown person');

/** Option lists with labels for the screen (codes from the device's code tables, people by name). */
function labelledOptions(c: BriefcaseCase, tablesOnDevice: readonly ReferenceTable[], lists: OptionLists): Record<string, { key: string; label: string }[]> {
  const out: Record<string, { key: string; label: string }[]> = {};
  for (const t of tablesOnDevice) out[t.key] = t.values.map((v) => ({ key: v.key, label: v.label }));
  const names = new Map(c.people.map((p) => [p.personId, personLabel(p)]));
  for (const key of ['case.persons', 'case.children'])
    out[key] = (lists.get(key) ?? []).map((id) => ({ key: id, label: names.get(id) ?? 'Unknown person' }));
  return out;
}

async function catalogueEntry(c: BriefcaseCase, template: string | null): Promise<CatalogueFields | null> {
  return template ? (catalogueOf(c).find((t) => t.template === template) ?? null) : null;
}

async function contextFor(ctx: ServiceContext, c: BriefcaseCase): Promise<FormContext> {
  const label = await labeller(ctx.db, ['participant-role']);
  const agencyName = await getMeta(ctx.db, 'agency_name');
  return assessmentContext(c, { displayName: ctx.userName, agencyName }, agencyNow(ctx.clock.now(), ctx.timeZone), label);
}

async function definitionOf(db: Sql, formKey: string): Promise<FormDefinition> {
  const f = await brief.getForm<FormDefinition>(db, formKey);
  if (!f) throw new Error('FORM_NOT_ON_DEVICE');
  return f.definition;
}

/**
 * Brings an assessment CCWIS holds onto the device (first open), or refreshes the device's settled copy
 * when the briefcase has a newer version. Unsent work on the device is never overwritten.
 */
async function ensureLocal(ctx: ServiceContext, kind: CaseKind, caseId: string, id: string): Promise<repo.AssessmentRecord> {
  const c = await caseOf(ctx.db, kind, caseId);
  const p = briefcaseItems(c).find((x) => x.id === id);
  const rec = await repo.getAssessment(ctx.db, id);
  const now = nowIso(ctx);
  if (!rec) {
    if (!p) throw new Error('ASSESSMENT_NOT_FOUND');
    const def = await brief.getForm<FormDefinition>(ctx.db, p.formKey);
    const answers = def ? normaliseResponse(def.definition, (p.answers ?? {}) as FormResponse) : (p.answers ?? {});
    await repo.insertAssessment(ctx.db, {
      id,
      caseKind: kind,
      caseId,
      template: p.template ?? null,
      formKey: p.formKey,
      formVersion: p.formVersion,
      label: p.label,
      state: 'synced',
      answers: answers as FormResponse,
      baseAnswers: answers as FormResponse,
      origin: 'server',
      serverStatus: p.status as repo.ServerStatus,
      serverVersion: p.version,
      childPersonId: p.childPersonId ?? p.childPersonIds?.[0] ?? null,
      result: p.result ?? null,
      decisionNote: p.decisionNote ?? null,
      createdAt: p.updatedAt,
      submittedAt: p.submittedAt ?? null,
      syncedAt: now,
      now,
    });
    ctx.db.touch('assessment');
    return (await repo.getAssessment(ctx.db, id))!;
  }
  if (p && rec.state === 'synced' && (rec.serverVersion ?? -1) < p.version && !(await openCommands(ctx.db, id)).length) {
    const def = await brief.getForm<FormDefinition>(ctx.db, p.formKey);
    await repo.adoptServerCopy(ctx.db, id, serverCopy(p, def?.definition ?? null), now);
    ctx.db.touch('assessment');
    return (await repo.getAssessment(ctx.db, id))!;
  }
  return rec;
}

function serverCopy(p: BriefcaseAssessment, def: FormDefinition | null) {
  const answers = (def ? normaliseResponse(def, (p.answers ?? {}) as FormResponse) : (p.answers ?? {})) as FormResponse;
  return {
    answers,
    version: p.version,
    status: p.status as repo.ServerStatus,
    formKey: p.formKey,
    formVersion: p.formVersion,
    label: p.label,
    result: p.result ?? null,
    decisionNote: p.decisionNote ?? null,
    childPersonId: p.childPersonId ?? p.childPersonIds?.[0] ?? null,
  };
}

/** Opens an assessment (MOB-FORM-01): definition, pre-fill context, option lists, read-only or not. */
export async function openAssessment(ctx: ServiceContext, kind: CaseKind, caseId: string, id: string): Promise<OpenAssessment> {
  let record = await ensureLocal(ctx, kind, caseId, id);
  // Older clients could leave a submit command queued when the worker kept their changes.
  if (submissionsWithSupersededSave(await outbox.listForRecord(ctx.db, id)).length) {
    const now = nowIso(ctx);
    const repaired = await ctx.db.transaction(async (tx) => {
      if (!(await supersedeBlockedSubmissions(tx, id, now))) return false;
      if ((await repo.getAssessment(tx, id))?.state === 'queued') await repo.setState(tx, id, 'draft', now);
      return true;
    });
    if (repaired) {
      record = (await repo.getAssessment(ctx.db, id)) ?? record;
      ctx.db.touch('assessment', 'outbox');
    }
  }
  const c = await caseOf(ctx.db, kind, caseId);
  const definition = await definitionOf(ctx.db, record.formKey);
  const today = agencyNow(ctx.clock.now(), ctx.timeZone).slice(0, 10);
  const onDevice = await tables(ctx.db, codeTables(definition));
  const lists = optionLists(kind, c, onDevice, today);
  const open = await openCommands(ctx.db, id);
  const entry = await catalogueEntry(c, record.template);
  const attention = [...open].reverse().find((i) => i.state === 'attention');
  return {
    record,
    definition,
    context: await contextFor(ctx, c),
    lists,
    children: assessmentChildren(kind, c.people, today).map((p) => p.personId),
    perChild: entry?.perChild ?? false,
    editable: editableNow(record, open),
    status: display(record, open),
    attentionReason: attention?.reason ?? null,
    options: labelledOptions(c, onDevice, lists),
    noApproval: entry?.noApproval ?? false,
  };
}

// ----- worker actions ----------------------------------------------------------------------------

/** MOB-FORM-01: starts an assessment from the case's catalogue, saved on the device at once. */
export async function startAssessment(
  ctx: ServiceContext,
  kind: CaseKind,
  caseId: string,
  template: string,
  opts: { childPersonId?: string | null } = {},
): Promise<string> {
  const c = await caseOf(ctx.db, kind, caseId);
  const entry = startableTemplates(c).find((t) => t.template === template);
  if (!entry) throw new Error('TEMPLATE_NOT_OFFERED');
  const f = await brief.getForm<FormDefinition>(ctx.db, entry.form);
  if (!f) throw new Error('FORM_NOT_ON_DEVICE');
  const label = (await labeller(ctx.db, [templateTable(kind)]))(templateTable(kind), template);
  const id = newId(ctx);
  const now = nowIso(ctx);
  await repo.insertAssessment(ctx.db, {
    id,
    caseKind: kind,
    caseId,
    template,
    formKey: f.key,
    formVersion: f.version,
    label,
    state: 'draft',
    answers: initialAnswers(f.definition, await contextFor(ctx, c)),
    baseAnswers: null,
    origin: 'device',
    serverStatus: null,
    serverVersion: null,
    childPersonId: opts.childPersonId ?? null,
    createdAt: now,
    now,
  });
  ctx.db.touch('assessment');
  return id;
}

/** MOB-VIS-03 for assessments: each change is written to the encrypted store at once. */
export async function saveAnswers(
  ctx: ServiceContext,
  id: string,
  answers: FormResponse,
  opts: { childPersonId?: string | null } = {},
): Promise<void> {
  const rec = await repo.getAssessment(ctx.db, id);
  if (!rec) throw new Error('ASSESSMENT_NOT_FOUND');
  if (!editableNow(rec, await openCommands(ctx.db, id))) throw new Error('ASSESSMENT_READ_ONLY');
  const now = nowIso(ctx);
  await ctx.db.transaction(async (tx) => {
    await repo.updateAnswers(tx, id, answers, opts.childPersonId !== undefined ? opts.childPersonId : rec.childPersonId, now);
    // Unsaved changes: whatever is queued holds older answers until the worker saves or submits.
    if (rec.state === 'synced' || rec.state === 'queued') await repo.setState(tx, id, 'draft', now);
  });
  ctx.db.touch('assessment');
}

interface Checked {
  rec: repo.AssessmentRecord;
  c: BriefcaseCase;
  def: FormDefinition;
  entry: CatalogueFields | null;
  errors: ErrorDetail[];
}

async function check(ctx: ServiceContext, id: string, draft: boolean): Promise<Checked> {
  const rec = await repo.getAssessment(ctx.db, id);
  if (!rec) throw new Error('ASSESSMENT_NOT_FOUND');
  const c = await caseOf(ctx.db, rec.caseKind, rec.caseId);
  const def = await definitionOf(ctx.db, rec.formKey);
  const today = agencyNow(ctx.clock.now(), ctx.timeZone).slice(0, 10);
  const lists = optionLists(rec.caseKind, c, await tables(ctx.db, codeTables(def)), today);
  const errors = checkAnswers(def, rec.answers, lists, draft);
  const entry = await catalogueEntry(c, rec.template);
  const covered = coveredChildren(
    entry?.perChild ?? false,
    def,
    rec.answers,
    rec.childPersonId,
    lists.get('case.children') ?? [],
    draft,
  );
  if (covered.error) errors.push(covered.error);
  return { rec, c, def, entry, errors };
}

function refuse(reason: SendFailure, message: string, field?: string): SendResult {
  return { ok: false, reason, errors: [{ ...(field ? { field } : {}), code: reason.toUpperCase().replace('-', '_'), message }] };
}

/**
 * Settles what is already queued for the assessment before new commands: a command that never left the
 * device, or one CCWIS refused, is superseded; one that may be with CCWIS stops the action.
 */
async function blockedBy(db: Sql, id: string): Promise<SendResult | null> {
  const open = await openCommands(db, id);
  if (open.some(maybeSent)) return refuse('in-flight', IN_FLIGHT_MESSAGE);
  if (open.some((i) => i.state === 'attention' && i.reason === 'conflict')) return refuse('conflict', CONFLICT_MESSAGE);
  return null;
}

async function supersedeOpen(tx: Sql, id: string, now: string): Promise<void> {
  for (const i of await openCommands(tx, id)) await outbox.markSuperseded(tx, i.commandId, now);
}

function envelope(ctx: ServiceContext, rec: repo.AssessmentRecord, now: string) {
  return {
    caseRef: { kind: rec.caseKind, id: rec.caseId },
    recordId: rec.id,
    capturedAt: toZonedIso(ctx.clock.now(), ctx.timeZone),
    clockOffsetMs: ctx.clock.offsetMs(),
    priority: outbox.priorityOf('assessment.save'),
    now,
  };
}

/**
 * MOB-FORM-01: saves the assessment to CCWIS as a draft, so the web shows it too. A draft may leave
 * required answers empty but not give wrong ones (validateAssessment `draft`).
 */
export async function saveDraftToCcwis(ctx: ServiceContext, id: string): Promise<SendResult> {
  const { rec, errors } = await check(ctx, id, true);
  if (!editableNow(rec, await openCommands(ctx.db, id))) return refuse('read-only', MESSAGES.notEditable);
  const blocked = await blockedBy(ctx.db, id);
  if (blocked) return blocked;
  const now = nowIso(ctx);
  if (errors.length) {
    await repo.setState(ctx.db, id, rec.state, now, { errors });
    ctx.db.touch('assessment');
    return { ok: false, reason: 'invalid', errors };
  }
  if (rec.serverVersion !== null && sameAnswers(rec.answers, rec.baseAnswers) && !(await openCommands(ctx.db, id)).length) {
    await repo.setState(ctx.db, id, 'synced', now, { errors: null });
    ctx.db.touch('assessment');
    return { ok: true, commandIds: [] };
  }
  const commandId = newId(ctx);
  await ctx.db.transaction(async (tx) => {
    await supersedeOpen(tx, id, now);
    const held = rec.serverVersion !== null;
    await outbox.enqueue(tx, {
      ...envelope(ctx, rec, now),
      commandId,
      type: 'assessment.save',
      baseVersion: held ? rec.serverVersion : null,
      payload: held
        ? reviseBody(rec.caseKind, rec.answers, rec.childPersonId)
        : createBody(rec.caseKind, { template: rec.template!, answers: rec.answers, childPersonId: rec.childPersonId, draft: true, supervisorId: null }),
    });
    await repo.setState(tx, id, 'queued', now, { errors: null });
  });
  ctx.db.touch('assessment', 'outbox');
  ctx.requestSync?.('submit');
  return { ok: true, commandIds: [commandId] };
}

/**
 * MOB-FORM-02: submits a completed assessment for supervisor approval (or completes it, for a template
 * that needs none); it reaches the supervisor's inbox (MOB-APPR-01). Every required answer is needed.
 * The assessment is read-only on the device from here.
 */
export async function submitAssessment(ctx: ServiceContext, id: string, opts: { supervisorId?: string | null } = {}): Promise<SendResult> {
  const { rec, errors } = await check(ctx, id, false);
  if (!editableNow(rec, await openCommands(ctx.db, id))) return refuse('read-only', MESSAGES.notEditable);
  const blocked = await blockedBy(ctx.db, id);
  if (blocked) return blocked;
  const now = nowIso(ctx);
  if (rec.template === null && rec.serverVersion === null) throw new Error('TEMPLATE_UNKNOWN');
  if (errors.length) {
    await repo.setState(ctx.db, id, rec.state, now, { errors });
    ctx.db.touch('assessment');
    return { ok: false, reason: 'invalid', errors };
  }
  const supervisorId = opts.supervisorId ?? null;
  const ids: string[] = [];
  await ctx.db.transaction(async (tx) => {
    const hadOpen = (await openCommands(tx, id)).length > 0;
    await supersedeOpen(tx, id, now);
    const base = envelope(ctx, rec, now);
    if (rec.serverVersion === null) {
      // C16: CCWIS's create with the device's id, sent for approval in the same call.
      const commandId = newId(ctx);
      await outbox.enqueue(tx, {
        ...base,
        commandId,
        type: 'assessment.save',
        baseVersion: null,
        payload: createBody(rec.caseKind, { template: rec.template!, answers: rec.answers, childPersonId: rec.childPersonId, draft: false, supervisorId }),
      });
      ids.push(commandId);
    } else {
      const dependsOn: string[] = [];
      if (hadOpen || !sameAnswers(rec.answers, rec.baseAnswers)) {
        const saveId = newId(ctx);
        await outbox.enqueue(tx, {
          ...base,
          commandId: saveId,
          type: 'assessment.save',
          baseVersion: rec.serverVersion,
          payload: reviseBody(rec.caseKind, rec.answers, rec.childPersonId),
        });
        ids.push(saveId);
        dependsOn.push(saveId);
      }
      const submitId = newId(ctx);
      await outbox.enqueue(tx, {
        ...base,
        commandId: submitId,
        type: 'assessment.submit',
        dependsOn,
        baseVersion: null,
        payload: sendBody(supervisorId),
      });
      ids.push(submitId);
    }
    await repo.setState(tx, id, 'queued', now, { errors: null, submittedAt: now, supervisorId });
  });
  ctx.db.touch('assessment', 'outbox');
  ctx.requestSync?.('submit');
  return { ok: true, commandIds: ids };
}

/** Deletes an assessment started on the device that CCWIS never received. */
export async function discardDeviceDraft(ctx: ServiceContext, id: string): Promise<void> {
  const rec = await repo.getAssessment(ctx.db, id);
  if (!rec) return;
  const all = await outbox.listForRecord(ctx.db, id);
  if (rec.serverVersion !== null || all.some((i) => i.state !== 'superseded' && !(i.state === 'queued' && i.correlationId === null)))
    throw new Error('NOT_A_DEVICE_DRAFT');
  const now = nowIso(ctx);
  await ctx.db.transaction(async (tx) => {
    await supersedeOpen(tx, id, now);
    await repo.deleteAssessment(tx, id);
  });
  ctx.db.touch('assessment', 'outbox');
}

/**
 * After a version conflict (409): keep the worker's answers and send them on CCWIS's newer version
 * (from the briefcase). The worker then saves or submits again.
 */
export async function keepMyChanges(ctx: ServiceContext, id: string): Promise<void> {
  const rec = await repo.getAssessment(ctx.db, id);
  if (!rec) throw new Error('ASSESSMENT_NOT_FOUND');
  const c = await caseOf(ctx.db, rec.caseKind, rec.caseId);
  const p = briefcaseItems(c).find((x) => x.id === id);
  if (!p) throw new Error('ASSESSMENT_NOT_FOUND');
  const now = nowIso(ctx);
  await ctx.db.transaction(async (tx) => {
    for (const i of await openCommands(tx, id)) if (i.state === 'attention') await outbox.markSuperseded(tx, i.commandId, now);
    await supersedeBlockedSubmissions(tx, id, now);
    await tx.run(`UPDATE assessment SET server_version = ?, server_status = ?, base_answers = ?, state = 'draft', errors = NULL, updated_at = ? WHERE id = ?`, [
      p.version,
      p.status,
      JSON.stringify(p.answers ?? {}),
      now,
      id,
    ]);
  });
  ctx.db.touch('assessment', 'outbox');
}

/** Drops the device's unsent changes and takes CCWIS's copy from the briefcase (after a conflict, or by choice). */
export async function takeCcwisCopy(ctx: ServiceContext, id: string): Promise<void> {
  const rec = await repo.getAssessment(ctx.db, id);
  if (!rec) throw new Error('ASSESSMENT_NOT_FOUND');
  const c = await caseOf(ctx.db, rec.caseKind, rec.caseId);
  const p = briefcaseItems(c).find((x) => x.id === id);
  if (!p) throw new Error('ASSESSMENT_NOT_FOUND');
  if ((await openCommands(ctx.db, id)).some(maybeSent)) throw new Error('ASSESSMENT_IN_FLIGHT');
  const def = await brief.getForm<FormDefinition>(ctx.db, p.formKey);
  const now = nowIso(ctx);
  await ctx.db.transaction(async (tx) => {
    await supersedeOpen(tx, id, now);
    await repo.adoptServerCopy(tx, id, serverCopy(p, def?.definition ?? null), now);
  });
  ctx.db.touch('assessment', 'outbox');
}

/** Removes settled assessments of cases that left the device (MOB-BRF-05); unsent work stays. */
export async function pruneAssessments(ctx: Pick<ServiceContext, 'db'>): Promise<number> {
  const n = await repo.pruneSettledWithoutCase(ctx.db);
  if (n) ctx.db.touch('assessment');
  return n;
}
