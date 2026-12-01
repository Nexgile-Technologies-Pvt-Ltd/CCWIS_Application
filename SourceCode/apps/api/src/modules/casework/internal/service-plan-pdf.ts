import type { PdfBlock } from '../../../common/assessment-pdf/assessment-blocks.js';
import { formatDate, formatInstant } from '../../../common/assessment-pdf/pdf-format.js';
import { PdfWriter } from '../../../common/assessment-pdf/pdf-writer.js';

export type PlanDocumentType = 'in-home' | 'out-of-home';

/** The document titles (B12 versions grid, Documents column). */
export const PLAN_DOCUMENT_TITLES: Readonly<Record<PlanDocumentType, string>> = {
  'in-home': 'In-Home Service Plan',
  'out-of-home': 'Out-of-Home Service Plan',
};

export interface PlanDocumentItem {
  readonly id: string;
  readonly parentId: string | null;
  readonly kind: string;
  readonly text: string;
  /** Labels, already resolved. */
  readonly status: string;
  readonly needs: string;
  readonly strengths: string;
  readonly beneficiaries: string;
  readonly responsible: string;
  readonly startOn: string | null;
  readonly endOn: string | null;
  readonly comments: string | null;
}

export interface PlanDocumentInput {
  readonly type: PlanDocumentType;
  readonly caseNumber: string;
  readonly planName: string | null;
  readonly versionNo: number;
  readonly createdAt: string;
  readonly startOn: string | null;
  readonly endOn: string | null;
  readonly statusLabel: string;
  readonly approvedAt: string | null;
  readonly approvedBy: string | null;
  readonly worker: string | null;
  readonly restricted: boolean;
  readonly beneficiaries: string;
  readonly items: readonly PlanDocumentItem[];
  /** In-Home: the candidacy grid (ID, Child Name, Determination, Criteria, EBP Referral, Reason). */
  readonly candidacies: readonly (readonly string[])[];
  /** Out-of-Home: each child in care (Child Name, Removal date). */
  readonly childrenInCare: readonly (readonly string[])[];
  readonly signatures: readonly (readonly string[])[];
  readonly timeZone: string;
  readonly generatedAt: Date;
  readonly confidentiality: string;
}

/** Points, as the assessment PDFs indent a nested block. */
const INDENT = 14;

const RESTRICTED =
  'RESTRICTED: this version was generated as Restricted. Share it only with those allowed to see restricted information.';

/** Every block of the plan document, in order (exported for tests). */
export function planDocumentBlocks(input: PlanDocumentInput): PdfBlock[] {
  const at = (v: string | null) => formatInstant(v, input.timeZone);
  const period = input.startOn ? `${formatDate(input.startOn)} to ${formatDate(input.endOn) || '-'}` : '-';
  const blocks: PdfBlock[] = [
    { kind: 'heading', text: PLAN_DOCUMENT_TITLES[input.type], level: 1 },
    ...(input.restricted ? [{ kind: 'text', text: RESTRICTED } as PdfBlock] : []),
    { kind: 'pair', label: 'Case number', value: input.caseNumber },
    { kind: 'pair', label: 'Service plan', value: input.planName ?? '-' },
    { kind: 'pair', label: 'Version', value: `${input.versionNo} (created ${at(input.createdAt)})` },
    { kind: 'pair', label: 'Effective', value: period },
    { kind: 'pair', label: 'Status', value: input.statusLabel },
    {
      kind: 'pair',
      label: 'Supervisor approval',
      value: input.approvedAt
        ? `${at(input.approvedAt)}${input.approvedBy ? `, ${input.approvedBy}` : ''}`
        : '-',
    },
    { kind: 'pair', label: 'Caseworker', value: input.worker ?? '-' },
    { kind: 'pair', label: 'Persons benefiting', value: input.beneficiaries || '-' },
  ];
  if (input.type === 'in-home') {
    blocks.push({ kind: 'heading', text: 'Candidacy', level: 2 });
    blocks.push(
      input.candidacies.length
        ? {
            kind: 'table',
            columns: ['ID', 'Child Name', 'Determination', 'Criteria', 'EBP Referral Made?', 'Reason'],
            rows: input.candidacies,
          }
        : { kind: 'text', text: 'No candidacy determination recorded.', muted: true },
    );
  } else {
    blocks.push({ kind: 'heading', text: 'Children in out-of-home care', level: 2 });
    blocks.push(
      input.childrenInCare.length
        ? { kind: 'table', columns: ['Child Name', 'Removal date'], rows: input.childrenInCare }
        : { kind: 'text', text: 'No child is in out-of-home care on this case.', muted: true },
    );
  }
  blocks.push({ kind: 'heading', text: 'Goals, objectives and actions', level: 2 });
  const goals = input.items.filter((i) => i.kind === 'goal');
  if (!goals.length) blocks.push({ kind: 'text', text: 'No goals recorded.', muted: true });
  for (const g of goals) {
    blocks.push({ kind: 'heading', text: `Goal: ${g.text}`, level: 3 });
    blocks.push({ kind: 'pair', label: 'Status', value: g.status });
    for (const o of input.items.filter((i) => i.parentId === g.id)) {
      blocks.push({ kind: 'pair', label: 'Objective', value: o.text, indent: INDENT });
      blocks.push({ kind: 'pair', label: 'Status', value: o.status, indent: INDENT });
      if (o.needs) blocks.push({ kind: 'pair', label: 'Related needs', value: o.needs, indent: INDENT });
      if (o.strengths)
        blocks.push({ kind: 'pair', label: 'Related strengths', value: o.strengths, indent: INDENT });
      const actions = input.items.filter((i) => i.parentId === o.id);
      if (actions.length)
        blocks.push({
          kind: 'table',
          indent: INDENT,
          columns: [
            'Action',
            'Person benefiting',
            'Person responsible',
            'Start',
            'End',
            'Status',
            'Comments',
          ],
          rows: actions.map((a) => [
            a.text,
            a.beneficiaries,
            a.responsible,
            formatDate(a.startOn),
            formatDate(a.endOn),
            a.status,
            a.comments ?? '',
          ]),
        });
    }
  }
  blocks.push({ kind: 'heading', text: 'Signatures', level: 2 });
  blocks.push(
    input.signatures.length
      ? { kind: 'table', columns: ['Name', 'Signer', 'How', 'Date'], rows: input.signatures }
      : { kind: 'text', text: 'No signatures recorded.', muted: true },
  );
  return blocks;
}

/** The plan document as a PDF (the same writer as the assessment PDFs, increment 223). */
export async function renderPlanDocument(input: PlanDocumentInput): Promise<Uint8Array> {
  const writer = await PdfWriter.create(`${PLAN_DOCUMENT_TITLES[input.type]} ${input.caseNumber}`);
  for (const b of planDocumentBlocks(input)) {
    if (b.kind === 'heading') writer.heading(b.text, b.level);
    else if (b.kind === 'pair') writer.pair(b.label, b.value, b.indent);
    else if (b.kind === 'text') writer.text(b.text, { indent: b.indent, muted: b.muted });
    else if (b.kind === 'table') writer.table(b.columns, b.rows, b.indent);
  }
  return writer.finish({
    generated: formatInstant(input.generatedAt, input.timeZone),
    confidentiality: input.confidentiality,
  });
}
