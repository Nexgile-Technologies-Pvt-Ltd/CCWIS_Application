import { createHash } from 'node:crypto';
import type { CaseKind, ReferenceTable } from '../../../../src/core/api/types';
import {
  ConcurrencyConflictError,
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
  codeTables,
  evaluate,
  subjectIds,
  validateResponse,
  type ErrorDetail,
  type FormDefinition,
  type FormResponse,
} from '../../../../src/core/shared';
import { toZonedIso } from '../../../../src/core/util/time';
import { UUID_RE } from '../../../../src/core/util/ids';
import { CpsAssessmentBody, CpsReviseBody, CpsSendBody } from '../../../../src/features/forms/schemas/assessment-cps';
import { ServiceAssessmentBody, ServiceReviseBody, ServiceSendBody } from '../../../../src/features/forms/schemas/assessment-service';
import { SignBody } from '../../../../src/features/forms/schemas/esign';
import type { BriefcaseAssessment, BriefcaseEnvelope, CatalogueFields } from '../../../../src/features/forms/types';
// The real CCWIS defaults (API contract §12). Read only; never changed from here.
import {
  ASSESSMENT_CATALOGUE,
  CJAMS_TEMPLATES,
  TEMPLATE_PLACEHOLDER_FORMS,
} from '../../../../../SourceCode/packages/model/src/defaults/assessments-templates';
import { CPS_IR_CODE_TABLES } from '../../../../../SourceCode/packages/model/src/defaults/cps-ir.code-tables';
import { ESIGN_CODE_TABLES, ESIGN_SETTINGS } from '../../../../../SourceCode/packages/model/src/defaults/esign';
import { INSTRUMENT_CODE_TABLES, RISK_ASSESSMENT, SAFETY_ASSESSMENT } from '../../../../../SourceCode/packages/model/src/defaults/cps-ir.forms';
import { SERVICE_PLAN_CJAMS_CODE_TABLES } from '../../../../../SourceCode/packages/model/src/defaults/service-plan-cjams';
import { APPROVAL_24H } from '../../../../../SourceCode/packages/model/src/defaults/work-inbox';
import { registerCommand, type CommandContext } from '../commands';
import { registerSeed } from '../seed';
import { registerAdmin, registerApprovalKind, type StandInResponse } from '../hooks';
import type { StandInApproval, StandInCase, StandInState, StandInUser } from '../state';
import { findCase } from '../views';

/**
 * Stand-in CCWIS for the forms feature (API contract §12): assessments on both case kinds (MOB-FORM-01,
 * MOB-FORM-02), their supervisor decisions (MOB-APPR-02) and in-person e-signatures (MOB-SIG-01,
 * MOB-SIG-02). Each handler follows the CCWIS service it stands in for, in its order and with its
 * messages:
 * - investigation/internal/cps-assessments.service.ts (submit, revise, send) and assessment-people.ts
 * - casework/internal/case-assessments.ts (submit, revise, send) and case-assessment-children.ts
 * - workflow/internal/assessment-lifecycle.ts and assessment-results.ts
 * - investigation/internal/cps-assessment-review.ts and casework/internal/case-assessment-review.ts
 * - esign/internal/esign.service.ts (sign, complete, decide)
 *
 * Simplifications, all on the server side only: a case has no program assignments (only templates
 * offered on every case are startable); the catalogue lists only templates whose form the stand-in CCWIS
 * ships; a result is the answer named "decision" or "riskLevel" (the shipped forms have no decision
 * tables); follow-ups, documents checklists and the PDF are not modelled.
 */

const ASSESSMENTS = 'forms.assessments';
const ENVELOPES = 'esign.envelopes';
const SIGNERS = 'esign.signers';
const SETTINGS = 'esign.settings';
const HOUR = 3_600_000;

export interface StandInAssessment {
  id: string;
  caseKind: CaseKind;
  caseId: string;
  template: string;
  formKey: string;
  formVersion: number;
  childPersonId: string | null;
  childPersonIds: string[];
  answers: FormResponse;
  status: 'draft' | 'submitted' | 'approved' | 'returned' | 'completed';
  result: string | null;
  submittedAt: string | null;
  decidedAt: string | null;
  decidedBy: string | null;
  routedTo: string | null;
  decisionNote: string | null;
  version: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  deleted: boolean;
}

export interface StandInEnvelope {
  id: string;
  caseId: string;
  childPersonId: string;
  documentId: string;
  documentSha256: string;
  title: string;
  status: 'draft' | 'out-for-signature' | 'signed' | 'executed' | 'voided';
  version: number;
  createdBy: string;
  createdAt: string;
}

export interface StandInSigner {
  id: string;
  envelopeId: string;
  position: number;
  name: string;
  role: string;
  personId: string | null;
  delivery: string;
  status: 'pending' | 'signed';
  method: 'typed' | 'drawn' | null;
  typedName: string | null;
  drawnImage: string | null;
  identityCheck: string | null;
  attested: boolean;
  signedSha256: string | null;
  signedAt: string | null;
  capturedBy: string | null;
  version: number;
}

function collection<T>(s: StandInState, name: string): Record<string, T> {
  s.records[name] ??= {};
  return s.records[name] as Record<string, T>;
}

export const assessmentsOf = (s: StandInState) => collection<StandInAssessment>(s, ASSESSMENTS);
export const envelopesOf = (s: StandInState) => collection<StandInEnvelope>(s, ENVELOPES);
export const signersOf = (s: StandInState) => collection<StandInSigner>(s, SIGNERS);

const keysOf = (s: StandInState, table: string) => s.referenceData.find((t) => t.key === table)?.values.map((v) => v.key) ?? [];
const labelOf = (s: StandInState, table: string, key: string) => s.referenceData.find((t) => t.key === table)?.values.find((v) => v.key === key)?.label;
const iso = (s: StandInState, ms: number) => toZonedIso(ms, s.timeZone);

// ----- catalogue (workflow/internal/assessment-results.ts catalogueEntry, assessment-lifecycle.ts) ---

interface Entry {
  template: string;
  form: string;
  category: string;
  dueDays: number;
  perChild: boolean;
  result: string;
  legacy: boolean;
  enabled: boolean;
  noApproval: boolean;
  programAreas: string[];
}

function catalogueEntry(template: string): Entry {
  const out = evaluate(ASSESSMENT_CATALOGUE, { template }).outputs[0];
  if (!out) throw new ValidationError(`No assessment template ${template} is configured.`);
  return {
    template,
    form: String(out['form']),
    category: String(out['category'] ?? ''),
    dueDays: Number(out['dueDays'] ?? 0),
    perChild: out['perChild'] === true,
    result: String(out['result'] ?? ''),
    legacy: out['legacy'] === true,
    enabled: out['enabled'] !== false,
    noApproval: out['noApproval'] === true,
    programAreas: String(out['programAreas'] ?? '')
      .split(',')
      .map((a) => a.trim())
      .filter(Boolean),
  };
}

function startableEntry(template: string): Entry {
  const entry = catalogueEntry(template);
  if (entry.legacy)
    throw new ValidationError('This is a read-only legacy assessment template; it cannot be started.', [
      { field: 'template', code: 'LEGACY_TEMPLATE', message: 'Legacy templates are view only.' },
    ]);
  if (!entry.enabled)
    throw new ValidationError('Your agency has not enabled this assessment template.', [
      { field: 'template', code: 'NOT_ENABLED', message: 'The agency has not enabled this template.' },
    ]);
  return entry;
}

/** The stand-in's cases carry no program assignments. */
const CASE_AREAS: readonly string[] = [];
const offeredOn = (e: Entry, areas: readonly string[]) => e.programAreas.length === 0 || e.programAreas.some((a) => areas.includes(a));

function assertOffered(e: Entry): void {
  if (offeredOn(e, CASE_AREAS)) return;
  const message = 'This assessment is not offered for the program assignments on this case.';
  throw new ValidationError(message, [{ field: 'template', code: 'NOT_OFFERED', message }]);
}

function assertCodes(s: StandInState, field: string, table: string, value: string): void {
  if (keysOf(s, table).includes(value)) return;
  throw new ValidationError('Choose values from the lists.', [{ field, code: 'UNKNOWN_CODE', message: `Choose a current value; "${value}" is not one.` }]);
}

function assertEditable(status: string): void {
  if (!['draft', 'returned'].includes(status)) throw new InvalidTransitionError('Only a draft or rejected assessment can be changed.');
}

function assertVersion(current: number, expected: number | null): void {
  if (expected !== null && expected !== current)
    throw new ConcurrencyConflictError('Someone else changed this assessment since you opened it. Reload and try again.', [
      { field: 'If-Match', code: 'STALE_VERSION', message: `You sent version ${expected}; it is now ${current}` },
    ]);
}

const savedStatus = (e: Entry, draft: boolean): StandInAssessment['status'] => (draft ? 'draft' : e.noApproval ? 'completed' : 'submitted');
const templateTable = (kind: CaseKind) => (kind === 'cps' ? 'assessment-type' : 'inhome-assessment-type');

function parseBody<T>(schema: { safeParse(v: unknown): { success: true; data: T } | { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } } }, body: unknown): T {
  const r = schema.safeParse(body);
  if (!r.success)
    throw new ValidationError(
      'Check the highlighted fields.',
      r.error.issues.map((i) => ({ field: i.path.map(String).join('.'), code: 'INVALID', message: i.message })),
    );
  return r.data;
}

// ----- answers (assessment-people.ts, case-assessment-children.ts, common/form-answers.ts) -----------

function ageOn(birthDate: string, today: string): number {
  const [by, bm, bd] = birthDate.split('-').map(Number) as [number, number, number];
  const [y, m, d] = today.split('-').map(Number) as [number, number, number];
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}

function people(s: StandInState, c: StandInCase, now: number): Record<string, string[]> {
  const today = iso(s, now).slice(0, 10);
  const documents = Object.values(s.documents)
    .filter((d) => d.subjectId === c.id && d.complete)
    .map((d) => d.id);
  const children =
    c.kind === 'service'
      ? c.people.filter((p) => p.roles.includes('child'))
      : c.people.filter(
          (p) =>
            p.roles.includes('alleged-victim') ||
            p.roles.includes('child') ||
            (p.roles.includes('household-member') && p.person?.birthDate != null && ageOn(p.person.birthDate, today) < 18),
        );
  return {
    'case.documents': documents,
    'case.persons': [...new Set(c.people.map((p) => p.personId))],
    'case.children': [...new Set(children.map((p) => p.personId))],
  };
}

function withChildRow(definition: FormDefinition, answers: FormResponse, childPersonId: string | undefined): FormResponse {
  if (!childPersonId) return answers;
  for (const field of definition.sections.flatMap((x) => x.fields)) {
    const column = field.type === 'grid' ? field.columns?.find((col) => col.subject) : undefined;
    const given = answers[field.key];
    if (column && (given === undefined || given === null || (Array.isArray(given) && given.length === 0)))
      return { ...answers, [field.key]: [{ [column.key]: childPersonId }] };
  }
  return answers;
}

function formOf(s: StandInState, key: string): { definition: FormDefinition; version: number } {
  const f = s.forms.find((x) => x.key === key);
  if (!f) throw new NotFoundError(`Form ${key} not found`);
  return { definition: f.definition as FormDefinition, version: f.version };
}

function validated(s: StandInState, form: FormDefinition, answers: FormResponse, lists: Record<string, string[]>, draft: boolean): void {
  const options = new Map<string, string[]>(Object.entries(lists));
  for (const table of codeTables(form)) if (!options.has(table)) options.set(table, keysOf(s, table));
  const problems = validateResponse(form, answers, (t) => options.get(t) ?? []).filter((p) => !draft || p.code !== 'REQUIRED');
  if (problems.length) throw new ValidationError('Check the highlighted answers.', problems as ErrorDetail[]);
}

function coveredChildren(perChild: boolean, form: FormDefinition, answers: FormResponse, childPersonId: string | undefined, children: readonly string[], draft: boolean): string[] {
  if (!perChild) return [];
  const fromGrid = subjectIds(form, answers);
  const ids = fromGrid.length ? fromGrid : childPersonId ? [childPersonId] : [];
  if (ids.some((id) => !children.includes(id)) || (!draft && ids.length === 0)) {
    const message = 'Choose the child this assessment is for.';
    throw new ValidationError(message, [{ field: 'childPersonId', code: 'REQUIRED', message }]);
  }
  return ids;
}

/** The checked answers, with a named child as the child grid's row (cps-assessments.service.ts checked). */
function checked(s: StandInState, c: StandInCase, entry: Entry, answers: FormResponse, childPersonId: string | undefined, draft: boolean, now: number) {
  const lists = people(s, c, now);
  const form = formOf(s, entry.form);
  const given = entry.perChild ? withChildRow(form.definition, answers, childPersonId) : answers;
  validated(s, form.definition, given, lists, draft);
  const children = coveredChildren(entry.perChild, form.definition, given, childPersonId, lists['case.children'] ?? [], draft);
  return { form, children, answers: given };
}

/** assessment-results.ts assessmentResult for a catalogue row without a decided result. */
const resultOf = (answers: FormResponse) => String(answers['decision'] ?? answers['riskLevel'] ?? '');

/** CPS only: one submission at a time per instrument and child (assessment-people.ts assertNoneWaiting). */
function assertNoneWaiting(s: StandInState, c: StandInCase, template: string, children: readonly string[], except: string | null): void {
  if (c.kind !== 'cps') return;
  const pending = Object.values(assessmentsOf(s)).find(
    (a) =>
      a.id !== except &&
      a.caseKind === 'cps' &&
      a.caseId === c.id &&
      a.template === template &&
      a.status === 'submitted' &&
      !a.deleted &&
      (children.length === 0 || a.childPersonIds.some((p) => children.includes(p))),
  );
  if (pending)
    throw new InvalidTransitionError('This assessment is already waiting for your supervisor. Wait for the decision before submitting it again.');
}

function loadAssessment(s: StandInState, c: StandInCase, id: string | null): StandInAssessment {
  const a = id ? assessmentsOf(s)[id] : undefined;
  if (!a || a.deleted || a.caseId !== c.id || a.caseKind !== c.kind) throw new NotFoundError('Assessment not found');
  return a;
}

// ----- approvals (cps-assessment-review.ts / case-assessment-review.ts queue) -------------------------

const APPROVE_CAP: Record<CaseKind, string> = { cps: 'investigation.case.approve', service: 'casework.case.approve' };
const APPROVAL_KIND: Record<CaseKind, string> = { cps: 'investigation.assessment', service: 'casework.assessment' };

function checkSupervisor(s: StandInState, kind: CaseKind, actor: StandInUser, supervisorId: string | null): void {
  if (!supervisorId) return;
  const approver = s.users.find((u) => u.id === supervisorId && u.permissions[APPROVE_CAP[kind]] === 'use');
  if (supervisorId === actor.id || !approver) {
    const message = kind === 'cps' ? 'Choose a supervisor who approves CPS cases.' : 'Choose a supervisor who approves service cases.';
    throw new ValidationError(message, [{ field: 'supervisorId', code: 'INVALID', message }]);
  }
}

function queueApproval(ctx: CommandContext, c: StandInCase, a: StandInAssessment, entry: Entry, supervisorId: string | null): void {
  const s = ctx.state;
  checkSupervisor(s, c.kind, ctx.user, supervisorId);
  const label = labelOf(s, templateTable(c.kind), a.template) ?? a.template;
  const generic = entry.category === 'safety' ? 'Safety assessment' : 'Risk assessment';
  const named = c.kind === 'service' || entry.result ? label : entry.category ? generic : label;
  const kind = APPROVAL_KIND[c.kind];
  const result = a.result ?? '';
  const out = evaluate(APPROVAL_24H, { kind, template: a.template, result }).outputs[0];
  const hours = Number(out?.['hours'] ?? 0);
  const assignee = supervisorId ?? c.supervisorId;
  if (!assignee) throw new ValidationError('This case has no supervisor to send it to.');
  // A resubmission replaces the earlier (decided) request for the same assessment.
  s.approvals = s.approvals.filter((x) => !(x.subjectId === a.id && x.status === 'pending'));
  s.approvals.push({
    id: randomId(ctx, `approval:${a.id}:${a.version}`),
    version: 0,
    kind,
    title: `${named} · ${c.caseNumber}`,
    summary: `Result: ${result || 'recorded'}`,
    submittedAt: iso(s, ctx.now),
    dueAt: iso(s, ctx.now + 48 * HOUR),
    ownSubmission: false,
    link: `${c.kind === 'cps' ? '/app/investigation/cases/' : '/app/casework/cases/'}${c.id}?assessment=${encodeURIComponent(a.id)}`,
    submittedByName: ctx.user.displayName,
    within: hours > 0 ? { hours, reason: String(out?.['reason'] ?? ''), by: new Date(ctx.now + hours * HOUR).toISOString() } : null,
    subjectType: kind,
    subjectId: a.id,
    assigneeId: assignee,
    submittedById: ctx.user.id,
    status: 'pending',
  });
}

/** A UUID derived from the command, so a replayed command makes the same row. */
function randomId(ctx: Pick<CommandContext, 'correlationId'>, salt: string): string {
  const h = createHash('sha256').update(`${ctx.correlationId}:${salt}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${((parseInt(h[16]!, 16) & 0x3) | 0x8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

// ----- the case's forms fields (src/features/forms/types.ts FormsCaseFields) ------------------------

function catalogueFor(s: StandInState, c: StandInCase): CatalogueFields[] {
  const instances = Object.values(assessmentsOf(s)).filter((a) => a.caseId === c.id && !a.deleted);
  const out: CatalogueFields[] = [];
  for (const template of keysOf(s, templateTable(c.kind))) {
    const e = catalogueEntry(template);
    if (!s.forms.some((f) => f.key === e.form)) continue;
    const mine = instances.filter((a) => a.template === template).length;
    const listed = e.legacy ? mine > 0 : e.enabled || mine > 0;
    if (!listed) continue;
    out.push({
      template,
      form: e.form,
      perChild: e.perChild,
      noApproval: e.noApproval,
      legacy: e.legacy,
      offered: e.enabled && !e.legacy && offeredOn(e, CASE_AREAS),
      dueDays: e.dueDays,
    });
  }
  return out;
}

function assessmentView(s: StandInState, a: StandInAssessment): BriefcaseAssessment {
  return {
    id: a.id,
    formKey: a.formKey,
    formVersion: a.formVersion,
    label: labelOf(s, templateTable(a.caseKind), a.template) ?? a.template,
    status: a.status,
    version: a.version,
    answers: a.answers as Record<string, unknown>,
    updatedAt: a.updatedAt,
    template: a.template,
    childPersonId: a.childPersonId,
    childPersonIds: a.childPersonIds,
    result: a.result,
    submittedAt: a.submittedAt,
    decisionNote: a.decisionNote,
    routedTo: a.routedTo,
  };
}

/** esign.settings `methods` (the agency's accepted signature methods), unless a test switch changed it. */
function methods(s: StandInState): string[] {
  const set = s.records[SETTINGS] as { methods?: string } | undefined;
  const value = set?.methods ?? String(evaluate(ESIGN_SETTINGS, { setting: 'methods' }).outputs[0]?.['value'] ?? '');
  return value.split(',').filter(Boolean);
}

function envelopeRows(s: StandInState, c: StandInCase): BriefcaseEnvelope[] {
  if (c.kind !== 'service') return [];
  const accepted = methods(s);
  const signers = Object.values(signersOf(s));
  return Object.values(envelopesOf(s))
    .filter((e) => e.caseId === c.id && (e.status === 'out-for-signature' || e.status === 'signed'))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .flatMap((e) =>
      signers
        .filter((x) => x.envelopeId === e.id)
        .sort((a, b) => a.position - b.position)
        .map((x) => ({
          id: e.id,
          signerId: x.id,
          title: e.title,
          documentId: e.documentId,
          sha256: e.documentSha256,
          signerName: x.name,
          status: x.status,
          envelopeStatus: e.status,
          position: x.position,
          role: x.role,
          delivery: x.delivery,
          methods: accepted,
        })),
    );
}

/** Rebuilds the case's forms fields and moves its version, so devices pull the change. */
export function refreshCase(s: StandInState, c: StandInCase, bump = true): void {
  const assessments = Object.values(assessmentsOf(s))
    .filter((a) => a.caseId === c.id && a.caseKind === c.kind && !a.deleted)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((a) => assessmentView(s, a));
  c.extra = { ...c.extra, assessmentTemplates: catalogueFor(s, c), assessments, envelopes: envelopeRows(s, c) };
  if (bump) c.version += 1;
}

function refreshAll(s: StandInState): void {
  for (const c of s.cases) refreshCase(s, c, false);
}

// ----- assessment.save and assessment.submit ---------------------------------------------------------

function create(ctx: CommandContext, c: StandInCase, id: string, payload: unknown) {
  const s = ctx.state;
  const body =
    c.kind === 'cps'
      ? (() => {
          const b = parseBody(CpsAssessmentBody, payload);
          return { ...b, template: b.type };
        })()
      : parseBody(ServiceAssessmentBody, payload);
  assertCodes(s, c.kind === 'cps' ? 'type' : 'template', templateTable(c.kind), body.template);
  const entry = startableEntry(body.template);
  assertOffered(entry);
  const draft = body.draft === true;
  const status = savedStatus(entry, draft);
  const { form, children, answers } = checked(s, c, entry, body.answers as FormResponse, body.childPersonId, draft, ctx.now);
  if (status === 'submitted') assertNoneWaiting(s, c, body.template, children, null);
  if (body.documentIds?.length) throw new ValidationError('Attach documents of this case only.', [{ field: 'documentIds', code: 'INVALID', message: 'Attach documents of this case only.' }]);
  const at = iso(s, ctx.now);
  const result = draft ? null : resultOf(answers);
  const a: StandInAssessment = {
    id,
    caseKind: c.kind,
    caseId: c.id,
    template: body.template,
    formKey: form.definition.key,
    formVersion: form.version,
    childPersonId: children[0] ?? null,
    childPersonIds: children,
    answers,
    status,
    result,
    submittedAt: draft ? null : at,
    decidedAt: status === 'completed' ? at : null,
    decidedBy: null,
    routedTo: body.supervisorId ?? null,
    decisionNote: null,
    version: 0,
    createdBy: ctx.user.id,
    createdAt: at,
    updatedAt: at,
    deleted: false,
  };
  assessmentsOf(s)[id] = a;
  if (status === 'submitted') queueApproval(ctx, c, a, entry, body.supervisorId ?? null);
  refreshCase(s, c);
  return { id, version: a.version, status, result };
}

function revise(ctx: CommandContext, c: StandInCase, id: string | null, baseVersion: number | null, payload: unknown) {
  const s = ctx.state;
  const body = c.kind === 'cps' ? { ...parseBody(CpsReviseBody, payload), childPersonId: undefined } : parseBody(ServiceReviseBody, payload);
  const a = loadAssessment(s, c, id);
  assertVersion(a.version, baseVersion);
  assertEditable(a.status);
  const entry = catalogueEntry(a.template);
  // CPS revises without naming a child; the service case may name one, else keeps its own.
  const childPersonId = c.kind === 'service' ? (body.childPersonId ?? a.childPersonId ?? undefined) : undefined;
  const { form, children, answers } = checked(s, c, entry, body.answers as FormResponse, childPersonId, true, ctx.now);
  if (body.documentIds?.length) throw new ValidationError('Attach documents of this case only.', [{ field: 'documentIds', code: 'INVALID', message: 'Attach documents of this case only.' }]);
  Object.assign(a, {
    answers,
    formKey: form.definition.key,
    formVersion: form.version,
    childPersonId: children[0] ?? a.childPersonId,
    childPersonIds: children.length ? children : a.childPersonIds,
    version: a.version + 1,
    updatedAt: iso(s, ctx.now),
  });
  refreshCase(s, c);
  return { id: a.id, version: a.version, status: a.status };
}

registerCommand('assessment.save', (ctx, env, c) => {
  if (!c || !env.caseRef) throw new ValidationError('An assessment needs a case.');
  if (!env.recordId || !UUID_RE.test(env.recordId)) throw new ValidationError('The assessment id is not valid.');
  if (env.baseVersion === null) {
    if (assessmentsOf(ctx.state)[env.recordId]) throw new ValidationError('An assessment with this id already exists.');
    return create(ctx, c, env.recordId, env.payload);
  }
  return revise(ctx, c, env.recordId, env.baseVersion, env.payload);
});

registerCommand('assessment.submit', (ctx, env, c) => {
  if (!c) throw new ValidationError('An assessment needs a case.');
  const s = ctx.state;
  const body = parseBody(c.kind === 'cps' ? CpsSendBody : ServiceSendBody, env.payload);
  const a = loadAssessment(s, c, env.recordId);
  if (!['draft', 'returned'].includes(a.status)) throw new InvalidTransitionError('This assessment is already with the supervisor.');
  const entry = catalogueEntry(a.template);
  const { children } = checked(s, c, entry, a.answers, a.childPersonId ?? undefined, false, ctx.now);
  const status = savedStatus(entry, false);
  if (status === 'submitted') assertNoneWaiting(s, c, a.template, children, a.id);
  const at = iso(s, ctx.now);
  Object.assign(a, {
    status,
    result: resultOf(a.answers),
    childPersonId: children[0] ?? null,
    childPersonIds: children,
    submittedAt: at,
    routedTo: body.supervisorId ?? null,
    decidedBy: null,
    decidedAt: status === 'completed' ? at : null,
    version: a.version + 1,
    updatedAt: at,
  });
  if (status === 'submitted') queueApproval(ctx, c, a, entry, body.supervisorId ?? null);
  refreshCase(s, c);
  return { id: a.id, version: a.version, status: a.status, result: a.result };
});

// The supervisor's decision on an assessment (cps-assessment-review.ts / case-assessment-review.ts decide).
function decideAssessment(s: StandInState, row: StandInApproval, decision: 'approve' | 'return', note: string | null, user: StandInUser, now: number) {
  const a = row.subjectId ? assessmentsOf(s)[row.subjectId] : undefined;
  if (!a) return undefined;
  const status = decision === 'approve' ? 'approved' : 'returned';
  Object.assign(a, {
    status,
    decidedBy: user.id,
    decidedAt: iso(s, now),
    decisionNote: note ?? a.decisionNote,
    version: a.version + 1,
    updatedAt: iso(s, now),
  });
  const c = findCase(s, a.caseKind, a.caseId);
  if (c) refreshCase(s, c);
  return { id: a.id, status };
}
registerApprovalKind('investigation.assessment', decideAssessment);
registerApprovalKind('casework.assessment', decideAssessment);

// ----- esign.sign (esign.service.ts sign) ------------------------------------------------------------

const bad = (field: string, message: string) => new ValidationError(message, [{ field, code: 'INVALID', message }]);
const DRAWN = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;
const MAX_DRAWN = 200_000;

/** documents.verify: the stored file is still the one the envelope was made for. */
function verify(s: StandInState, documentId: string, sha256: string): boolean {
  const doc = s.documents[documentId];
  return !!doc && doc.complete && doc.sha256 === sha256;
}

registerCommand('esign.sign', (ctx, env, c) => {
  if (!c) throw new ValidationError('A signature needs a case.');
  const s = ctx.state;
  const input = parseBody(SignBody, env.payload);
  const signer = env.recordId ? signersOf(s)[env.recordId] : undefined;
  if (!signer) throw new NotFoundError('Signer not found');
  const e = envelopesOf(s)[signer.envelopeId];
  if (!e || e.caseId !== c.id || c.kind !== 'service') throw new NotFoundError('Envelope not found');
  if (c.sealed) throw new ForbiddenError('This case is sealed.');
  if (c.workerId !== ctx.user.id) throw new ForbiddenError('Only the family worker of this case prepares and collects signatures.');
  if (e.status !== 'out-for-signature') throw new InvalidTransitionError('The envelope is not out for signature.');
  const signers = Object.values(signersOf(s))
    .filter((x) => x.envelopeId === e.id)
    .sort((a, b) => a.position - b.position);
  const next = signers.find((x) => x.status === 'pending');
  if (signer.id !== next?.id) throw new InvalidTransitionError(`${next?.name ?? 'Nobody'} signs next.`);
  if (signer.delivery !== 'in-person') throw new InvalidTransitionError('This signer signs through the portal or by email, not in person.');
  const accepted = methods(s);
  if (!accepted.includes(input.method)) throw bad('method', `The agency accepts ${accepted.join(' or ')} signatures.`);
  assertCodes(s, 'identityCheck', 'signature-identity-check', input.identityCheck);
  if (!input.attested) throw bad('attested', 'The signer must confirm the attestation.');
  if (input.typedName.trim().toLowerCase() !== signer.name.toLowerCase()) throw bad('typedName', `Type the signer's name as recorded: ${signer.name}.`);
  if (input.method === 'drawn' && !DRAWN.test(input.drawnImage ?? '')) throw bad('drawnImage', 'Draw the signature.');
  if ((input.drawnImage?.length ?? 0) > MAX_DRAWN) throw bad('drawnImage', 'The drawn signature is too large.');
  if (!verify(s, e.documentId, e.documentSha256))
    throw new InvalidTransitionError('The document has changed since the envelope was made. Void it and start again.');
  Object.assign(signer, {
    status: 'signed',
    method: input.method,
    typedName: input.typedName.trim(),
    drawnImage: input.method === 'drawn' ? input.drawnImage! : null,
    identityCheck: input.identityCheck,
    attested: true,
    signedSha256: e.documentSha256,
    signedAt: iso(s, ctx.now),
    capturedBy: ctx.user.id,
    version: signer.version + 1,
  });
  if (signers.every((x) => x.id === signer.id || x.status === 'signed')) {
    // complete(): the envelope waits for the case supervisor to execute it.
    e.status = 'signed';
    e.version += 1;
    if (c.supervisorId)
      s.approvals.push({
        id: randomId(ctx, `esign:${e.id}`),
        version: 0,
        kind: 'esign.execution',
        title: `Execute signed document · ${c.caseNumber}`,
        summary: e.title.slice(0, 120),
        submittedAt: iso(s, ctx.now),
        dueAt: iso(s, ctx.now + 72 * HOUR),
        ownSubmission: false,
        link: `/app/casework/cases/${c.id}`,
        submittedByName: ctx.user.displayName,
        within: null,
        subjectType: 'esign.envelope',
        subjectId: e.id,
        assigneeId: c.supervisorId,
        submittedById: ctx.user.id,
        status: 'pending',
      });
  }
  refreshCase(s, c);
  return { id: signer.id, version: signer.version, envelopeId: e.id, envelopeStatus: e.status };
});

// The supervisor executes the signed envelope, or refuses it (esign.service.ts decide). Refusing voids it.
registerApprovalKind('esign.execution', (s, row, decision) => {
  const e = row.subjectId ? envelopesOf(s)[row.subjectId] : undefined;
  if (!e) return undefined;
  e.status = decision === 'approve' ? 'executed' : 'voided';
  e.version += 1;
  const c = findCase(s, 'service', e.caseId);
  if (c) refreshCase(s, c);
  return { id: e.id, status: e.status };
});

// ----- seed: forms, code tables, a supervisor who approves, assessments and an envelope -------------

/** Code tables the forms feature uses, with the values CCWIS ships. */
function formsReferenceData(): ReferenceTable[] {
  const want = ['assessment-type', 'inhome-assessment-type', 'safety-decision', 'risk-level', 'signer-role', 'signature-delivery', 'signature-identity-check'];
  const all = [...CPS_IR_CODE_TABLES, ...SERVICE_PLAN_CJAMS_CODE_TABLES, ...INSTRUMENT_CODE_TABLES, ...ESIGN_CODE_TABLES] as readonly {
    key: string;
    values: readonly { key: string; label: string }[];
  }[];
  return want.flatMap((key) => {
    const t = all.find((x) => x.key === key);
    return t ? [{ key, version: 1, values: t.values.map((v) => ({ key: v.key, label: v.label })) }] : [];
  });
}

/** The forms the stand-in CCWIS ships: the generic safety and risk instruments and one placeholder form. */
const SHIPPED_PLACEHOLDERS = ['shelter-care-authorization'];

export const FORMS_SEED = {
  /** Synthetic document bytes the seeded envelope is made for. */
  documentText: 'Synthetic family service agreement for the Okafor family. Not a real document.',
};

registerSeed((s, now, { id, iso: at }) => {
  const forms: FormDefinition[] = [
    SAFETY_ASSESSMENT,
    RISK_ASSESSMENT,
    ...TEMPLATE_PLACEHOLDER_FORMS.filter((f) => SHIPPED_PLACEHOLDERS.some((t) => f.key === catalogueEntry(t).form)),
  ];
  for (const f of forms) s.forms.push({ key: f.key, version: f.version, definition: f });
  for (const t of formsReferenceData()) if (!s.referenceData.some((x) => x.key === t.key)) s.referenceData.push(t);
  void CJAMS_TEMPLATES;

  const supervisor = s.users.find((u) => u.username === 'supervisor1');
  if (supervisor) Object.assign(supervisor.permissions, { 'investigation.case.approve': 'use', 'casework.case.approve': 'use' });
  const worker = s.users.find((u) => u.username === 'worker1')!;

  // A safety assessment kept as a draft in CCWIS on the Calder CPS case (one child named, decision open).
  const calder = s.cases.find((c) => c.kind === 'cps' && c.caseLabel === 'Calder family');
  if (calder) {
    const child = calder.people.find((p) => p.roles.includes('alleged-victim'))!;
    const created = at(now - 20 * HOUR);
    assessmentsOf(s)[id()] = {
      id: '',
      caseKind: 'cps',
      caseId: calder.id,
      template: 'safety',
      formKey: SAFETY_ASSESSMENT.key,
      formVersion: SAFETY_ASSESSMENT.version,
      childPersonId: child.personId,
      childPersonIds: [child.personId],
      answers: { threatSupervision: true, threatNotes: 'Synthetic note: the children were alone for part of the afternoon.' },
      status: 'draft',
      result: null,
      submittedAt: null,
      decidedAt: null,
      decidedBy: null,
      routedTo: null,
      decisionNote: null,
      version: 0,
      createdBy: worker.id,
      createdAt: created,
      updatedAt: created,
      deleted: false,
    };
  }

  // A shelter care authorization the supervisor returned on the Okafor service case.
  const okafor = s.cases.find((c) => c.kind === 'service' && c.caseLabel === 'Okafor family');
  if (okafor) {
    const sent = at(now - 3 * 24 * HOUR);
    assessmentsOf(s)[id()] = {
      id: '',
      caseKind: 'service',
      caseId: okafor.id,
      template: 'shelter-care-authorization',
      formKey: catalogueEntry('shelter-care-authorization').form,
      formVersion: 2,
      childPersonId: null,
      childPersonIds: [],
      answers: {
        completedOn: at(now - 4 * 24 * HOUR).slice(0, 10),
        completedBy: worker.displayName,
        summary: 'Synthetic summary of the shelter care authorization.',
        supervisorName: 'Casey Whitfield',
        workerName: worker.displayName,
      },
      status: 'returned',
      result: '',
      submittedAt: sent,
      decidedAt: at(now - 2 * 24 * HOUR),
      decidedBy: supervisor?.id ?? null,
      routedTo: null,
      decisionNote: 'Add the date of the hearing to the summary.',
      version: 2,
      createdBy: worker.id,
      createdAt: sent,
      updatedAt: at(now - 2 * 24 * HOUR),
      deleted: false,
    };

    // A family service agreement out for signature: the parent and the youth sign in person, then a
    // caregiver through the portal (MOB-SIG-01, MOB-SIG-02).
    const bytes = Buffer.from(FORMS_SEED.documentText, 'utf8');
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const documentId = id();
    s.documents[documentId] = {
      id: documentId,
      userId: worker.id,
      subjectType: 'casework.service-case',
      subjectId: okafor.id,
      category: 'signed-agreements',
      title: 'Family service agreement',
      fileName: 'family-service-agreement.pdf',
      contentType: 'application/pdf',
      sizeBytes: bytes.length,
      sha256,
      uploaded: { sha256, sizeBytes: bytes.length, at: at(now - 2 * 24 * HOUR) },
      complete: true,
      uploadToken: '',
      uploadExpiresAt: '',
      createdAt: at(now - 2 * 24 * HOUR),
    };
    const child = okafor.people.find((p) => p.roles.includes('child'))!;
    const parent = okafor.people.find((p) => p.roles.includes('parent'))!;
    const envelopeId = id();
    envelopesOf(s)[envelopeId] = {
      id: envelopeId,
      caseId: okafor.id,
      childPersonId: child.personId,
      documentId,
      documentSha256: sha256,
      title: 'Family service agreement',
      status: 'out-for-signature',
      version: 1,
      createdBy: worker.id,
      createdAt: at(now - 2 * 24 * HOUR),
    };
    const name = (p: typeof parent) => `${p.person?.givenName ?? ''} ${p.person?.familyName ?? ''}`.trim();
    const signer = (position: number, signerName: string, role: string, personId: string | null, delivery: string): StandInSigner => ({
      id: id(),
      envelopeId,
      position,
      name: signerName,
      role,
      personId,
      delivery,
      status: 'pending',
      method: null,
      typedName: null,
      drawnImage: null,
      identityCheck: null,
      attested: false,
      signedSha256: null,
      signedAt: null,
      capturedBy: null,
      version: 0,
    });
    for (const x of [
      signer(1, name(parent), 'parent', parent.personId, 'in-person'),
      signer(2, name(child), 'youth', child.personId, 'in-person'),
      signer(3, 'Morgan Reyes', 'caregiver', null, 'portal'),
    ])
      signersOf(s)[x.id] = x;
  }
  // Ids are given after the rows are made, so each row's id is its key.
  for (const [k, a] of Object.entries(assessmentsOf(s))) a.id = k;
  refreshAll(s);
});

// ----- test switches (/__stand-in/forms/...) -------------------------------------------------------------

const ok = (body: object): StandInResponse => ({ status: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

registerAdmin((s, req, now) => {
  if (req.method !== 'POST') return undefined;
  // Someone changes the assessment in CCWIS, so the device's next save meets a version conflict.
  let hit = req.sub.match(/^\/forms\/assessments\/([0-9a-f-]{36})\/edit$/);
  if (hit) {
    const a = assessmentsOf(s)[hit[1]!];
    if (!a) return { status: 404, body: { error: 'no such assessment' } };
    Object.assign(a, { answers: { ...a.answers, ...((req.body['answers'] as object) ?? {}) }, version: a.version + 1, updatedAt: iso(s, now) });
    const c = findCase(s, a.caseKind, a.caseId);
    if (c) refreshCase(s, c);
    return ok({ id: a.id, version: a.version });
  }
  // The stored file changes after the envelope was made: the next signature is refused.
  hit = req.sub.match(/^\/forms\/documents\/([0-9a-f-]{36})\/replace$/);
  if (hit) {
    const doc = s.documents[hit[1]!];
    if (!doc) return { status: 404, body: { error: 'no such document' } };
    const sha256 = createHash('sha256').update(String(req.body['text'] ?? `changed ${now}`)).digest('hex');
    doc.sha256 = sha256;
    doc.uploaded = { sha256, sizeBytes: doc.sizeBytes, at: iso(s, now) };
    return ok({ id: doc.id, sha256 });
  }
  // The agency's accepted signature methods (esign.settings `methods`).
  if (req.sub === '/forms/esign-methods') {
    s.records[SETTINGS] = { methods: String(req.body['methods'] ?? 'typed,drawn') };
    for (const c of s.cases) if (c.kind === 'service') refreshCase(s, c);
    return ok({ methods: methods(s) });
  }
  return undefined;
});
