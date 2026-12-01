import { describe, expect, it } from 'vitest';
import { pdfText } from '../../../common/assessment-pdf/pdf-text.fixture.js';
import { type PlanDocumentInput, planDocumentBlocks, renderPlanDocument } from './service-plan-pdf.js';

const input = (over: Partial<PlanDocumentInput> = {}): PlanDocumentInput => ({
  type: 'in-home',
  caseNumber: 'SVC-26-00001',
  planName: 'SYN Family Service Plan',
  versionNo: 2,
  createdAt: '2026-10-01T15:00:00Z',
  startOn: '2026-10-01',
  endOn: '2027-03-31',
  statusLabel: 'Approved',
  approvedAt: '2026-10-05T15:00:00Z',
  approvedBy: 'SYN Supervisor',
  worker: 'SYN Worker',
  restricted: false,
  beneficiaries: 'SYN Parent, SYN Child',
  items: [
    {
      id: 'g',
      parentId: null,
      kind: 'goal',
      text: 'Parenting youth needs are met',
      status: 'In Progress',
      needs: '',
      strengths: '',
      beneficiaries: '',
      responsible: '',
      startOn: null,
      endOn: null,
      comments: null,
    },
    {
      id: 'o',
      parentId: 'g',
      kind: 'objective',
      text: 'SYN: steady routines',
      status: 'In Progress',
      needs: 'Parenting skills',
      strengths: 'Motivated to make changes',
      beneficiaries: '',
      responsible: '',
      startOn: null,
      endOn: null,
      comments: null,
    },
    {
      id: 'a',
      parentId: 'o',
      kind: 'action',
      text: 'SYN: attend a parenting group',
      status: 'Achieved',
      needs: '',
      strengths: '',
      beneficiaries: 'SYN Parent',
      responsible: 'SYN Parent',
      startOn: '2026-10-02',
      endOn: '2026-12-31',
      comments: 'SYN: weekly',
    },
  ],
  candidacies: [['12', 'SYN Child', 'Yes', 'Prior Child Welfare Experience', 'No', '']],
  childrenInCare: [['SYN Child', '2026-09-30']],
  signatures: [['SYN Parent', 'Parent', 'Signed on the pad', '2026-10-06']],
  timeZone: 'America/Chicago',
  generatedAt: new Date('2026-11-05T15:00:00Z'),
  confidentiality: 'CONFIDENTIAL: SYN',
  ...over,
});

const texts = (i: PlanDocumentInput) =>
  planDocumentBlocks(i).map((b) =>
    b.kind === 'heading' || b.kind === 'text' ? b.text : b.kind === 'pair' ? b.label : b.kind,
  );

/** Increment 236 (B12 versions grid Documents; OOH-40 Print): the In-Home or Out-of-Home document. */
describe('service plan document', () => {
  it('prints the in-home plan with its candidacy grid', () => {
    const t = texts(input());
    expect(t[0]).toBe('In-Home Service Plan');
    expect(t).toContain('Candidacy');
    expect(t).not.toContain('Children in out-of-home care');
    expect(t).toContain('Goal: Parenting youth needs are met');
    expect(t).not.toContain(expect.stringMatching(/^RESTRICTED/));
  });

  it('prints the out-of-home plan with the children in care, and marks a restricted version', () => {
    const t = texts(input({ type: 'out-of-home', restricted: true }));
    expect(t[0]).toBe('Out-of-Home Service Plan');
    expect(t[1]).toMatch(/^RESTRICTED: this version was generated as Restricted/);
    expect(t).toContain('Children in out-of-home care');
    expect(t).not.toContain('Candidacy');
  });

  it('renders a PDF with the goals, objectives, actions and signatures', async () => {
    const { text, pages } = await pdfText(await renderPlanDocument(input({ type: 'out-of-home' })));
    expect(pages).toBeGreaterThanOrEqual(1);
    for (const s of [
      'Out-of-Home Service Plan',
      'SVC-26-00001',
      'SYN: steady routines',
      'Parenting skills',
      'SYN: attend', // a table cell wraps
      'Signed on the pad',
      'CONFIDENTIAL: SYN',
    ])
      expect(text).toContain(s);
  });
});
