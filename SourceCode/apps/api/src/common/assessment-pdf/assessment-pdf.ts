import {
  decisionField,
  type FormDefinition,
  type FormResponse,
  liveDecision,
  ratingSummary,
  scoreForm,
} from '@ccwis/engine-forms';
import { type BlockContext, formBlocks, type PdfBlock } from './assessment-blocks.js';
import { formatDate, formatInstant, isImageDataUrl, type OptionLabel } from './pdf-format.js';
import { PdfWriter } from './pdf-writer.js';

/**
 * Increment 223 (A-5, product owner 2026-11-04): the server-generated PDF of an assessment on the
 * CPS case or the service case — the record (title, case, people, status, submitted and approved
 * times, worker and supervisor, the supervisor's comments and signature), every section with its
 * shown answers, the computed scores and decision, the rating summary sheet (CANS) when the form
 * defines one, the history, and a footer on each page (page numbers, when it was generated and the
 * confidentiality line). Generic: everything comes from the form definition and the answers.
 */
export interface AssessmentPdfInput {
  /** The template's label, e.g. "CANS-F". */
  readonly title: string;
  readonly caseLabel: string;
  readonly caseNumber: string;
  /** The people the assessment is about (names). */
  readonly persons: readonly string[];
  /** Stored status key and its label. */
  readonly status: string;
  readonly statusLabel: string;
  readonly submittedAt: string | null;
  readonly decidedAt: string | null;
  readonly worker: string | null;
  /** Who it was sent to (or the case supervisor). */
  readonly supervisor: string | null;
  readonly decidedBy: string | null;
  readonly supervisorComments: string | null;
  readonly reviewedOn: string | null;
  readonly supervisorSignature: string | null;
  readonly result: string | null;
  readonly history: readonly { readonly at: string; readonly by: string; readonly status: string }[];
  /** The served form (its decision and scoring tables attached), or null for an instance without one. */
  readonly definition: FormDefinition | null;
  readonly answers: FormResponse | null;
  readonly label: OptionLabel;
  readonly reveal: boolean;
  readonly timeZone: string;
  readonly generatedAt: Date;
  readonly confidentiality: string;
}

const DONE = new Set(['approved', 'completed']);

function recordBlocks(input: AssessmentPdfInput, at: (v: string | null) => string): PdfBlock[] {
  const completed = input.status === 'completed';
  const pairs: [string, string][] = [
    [input.caseLabel, input.caseNumber],
    ['People', input.persons.join(', ') || '—'],
    ['Status', input.statusLabel],
    ['Assessment Submission Date Time', at(input.submittedAt) || '—'],
    [
      completed ? 'Completed Date Time' : 'Approval Date Time',
      DONE.has(input.status) ? at(input.decidedAt) || '—' : '—',
    ],
    ['Worker', input.worker ?? '—'],
  ];
  if (!completed)
    pairs.push(
      ['Supervisor', input.supervisor ?? '—'],
      ['Decided by', input.decidedBy ?? '—'],
      ['Supervisor Comments', input.supervisorComments || '—'],
    );
  if (input.reviewedOn) pairs.push(['Supervisor Reviewed Date', formatDate(input.reviewedOn)]);
  if (input.result) pairs.push(['Result', input.result]);
  const out: PdfBlock[] = [
    { kind: 'heading', level: 1, text: input.title },
    ...pairs.map(([label, value]): PdfBlock => ({ kind: 'pair', label, value })),
  ];
  if (!completed)
    out.push({
      kind: 'signature',
      label: 'Supervisor Signature',
      image: isImageDataUrl(input.supervisorSignature) ? input.supervisorSignature : null,
      caption: input.supervisorSignature
        ? `Signed by ${input.decidedBy ?? input.supervisor ?? 'the supervisor'} on ${at(input.decidedAt) || '—'}`
        : 'Not signed',
    });
  return out;
}

/** The scores (per column), the scored level and the form's decision, worked out by its tables. */
function computedBlocks(def: FormDefinition, answers: FormResponse, label: OptionLabel): PdfBlock[] {
  const out: PdfBlock[] = [];
  const scores = scoreForm(def, answers);
  if (scores && def.scoring) {
    out.push({
      kind: 'table',
      columns: ['Score', 'Total'],
      rows: def.scoring.columns.map((c) => [c.label, String(scores.totals[c.key] ?? 0)]),
    });
    if (scores.level) out.push({ kind: 'pair', label: 'Scored level', value: scores.level });
  }
  const field = decisionField(def);
  const decision = field ? liveDecision(def, field, answers) : null;
  if (field && decision)
    out.push({
      kind: 'pair',
      label: field.label,
      value: field.codeTable ? label(field.codeTable, decision) : decision,
    });
  return out.length ? [{ kind: 'heading', level: 2, text: 'Scores and decision' }, ...out] : [];
}

/** Increment 212's rating summary (the CANS Summary Sheet), when the form defines one. */
function summaryBlocks(def: FormDefinition, answers: FormResponse, label: OptionLabel): PdfBlock[] {
  const summary = ratingSummary(def, answers);
  if (!summary) return [];
  const out: PdfBlock[] = [{ kind: 'heading', level: 2, text: 'Summary Sheet' }];
  let group = '';
  for (const line of summary.lines) {
    if (line.group !== group) out.push({ kind: 'heading', level: 3, text: (group = line.group) });
    out.push({ kind: 'pair', label: line.label, value: line.items.join(', ') || 'None' });
  }
  const { action, immediate } = summary.actionable;
  out.push({ kind: 'pair', label: 'Actionable needs', value: `${action} action, ${immediate} immediate` });
  if (summary.rule) {
    out.push({ kind: 'heading', level: 3, text: summary.rule.label });
    for (const v of summary.rule.values)
      out.push({
        kind: 'pair',
        label: v.label,
        value: v.value ? `${label(v.codeTable, v.value)}${v.manual ? ' (entered)' : ''}` : 'Not worked out',
      });
  }
  return out;
}

function historyBlocks(input: AssessmentPdfInput, at: (v: string | null) => string): PdfBlock[] {
  return [
    { kind: 'heading', level: 2, text: 'History' },
    input.history.length
      ? {
          kind: 'table',
          columns: ['Updated date and time', 'Updated by', 'Status'],
          rows: input.history.map((h) => [at(h.at), h.by, h.status]),
        }
      : { kind: 'text', text: 'No history.', muted: true },
  ];
}

/** Every block of the document, in order (exported for tests). */
export function assessmentBlocks(input: AssessmentPdfInput): PdfBlock[] {
  const at = (v: string | null) => formatInstant(v, input.timeZone);
  const ctx: BlockContext = {
    label: input.label,
    reveal: input.reveal,
    timeZone: input.timeZone,
    signedBy: (key) =>
      /supervisor/i.test(key)
        ? `Signed by ${input.decidedBy ?? input.supervisor ?? 'the supervisor'} on ${at(input.decidedAt) || '—'}`
        : `Signed by ${input.worker ?? 'the worker'} on ${at(input.submittedAt) || '—'}`,
  };
  const { definition: def, answers } = input;
  const body =
    def && answers
      ? [
          ...formBlocks(def, answers, ctx),
          ...computedBlocks(def, answers, input.label),
          ...summaryBlocks(def, answers, input.label),
        ]
      : [
          {
            kind: 'text',
            text: 'The answers of this assessment are not available.',
            muted: true,
          } as PdfBlock,
        ];
  return [...recordBlocks(input, at), ...body, ...historyBlocks(input, at)];
}

async function draw(writer: PdfWriter, block: PdfBlock): Promise<void> {
  switch (block.kind) {
    case 'heading':
      return writer.heading(block.text, block.level);
    case 'pair':
      return writer.pair(block.label, block.value, block.indent);
    case 'text':
      return writer.text(block.text, { indent: block.indent, muted: block.muted });
    case 'table':
      return writer.table(block.columns, block.rows, block.indent);
    case 'signature': {
      writer.text(block.label, { indent: block.indent, bold: true });
      if (!block.image || !(await writer.image(block.image, block.caption, block.indent)))
        writer.text(block.caption, { indent: block.indent });
    }
  }
}

/** The assessment as a PDF file. */
export async function renderAssessmentPdf(input: AssessmentPdfInput): Promise<Uint8Array> {
  const writer = await PdfWriter.create(`${input.title} ${input.caseNumber}`);
  for (const block of assessmentBlocks(input)) await draw(writer, block);
  return writer.finish({
    generated: formatInstant(input.generatedAt, input.timeZone),
    confidentiality: input.confidentiality,
  });
}
