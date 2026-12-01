import type { FormDefinition } from '@ccwis/engine-forms';
import { evaluate } from '@ccwis/engine-rules';
import { ASSESSMENT_REQUIRED_DOCUMENTS, ASSESSMENT_TIMEFRAMES } from '@ccwis/model';
import { describe, expect, it } from 'vitest';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import {
  addMonthsOn,
  assertReview,
  assessmentLink,
  catalogueFor,
  checkedDocuments,
  copiedAnswers,
  listed,
  offeredOn,
  reassessmentDueOn,
  savedStatus,
  timeframesOf,
} from './assessment-lifecycle.js';
import type { CatalogueEntry } from './assessment-results.js';

const tx = {} as Tx;
const entry = (over: Partial<CatalogueEntry> = {}): CatalogueEntry => ({
  template: 'cans-ohp',
  form: 'assessment.cans-ohp',
  category: '',
  dueDays: 0,
  perChild: false,
  result: '',
  reviewedDate: false,
  legacy: false,
  enabled: true,
  noApproval: false,
  programAreas: [],
  reassessEveryMonths: 0,
  group: 'needs-strengths',
  ...over,
});
const tables = {
  [ASSESSMENT_TIMEFRAMES.key]: ASSESSMENT_TIMEFRAMES,
  [ASSESSMENT_REQUIRED_DOCUMENTS.key]: ASSESSMENT_REQUIRED_DOCUMENTS,
};
const defs = {
  decide: async (_tx: Tx, key: string, facts: Record<string, string | number | boolean | null>) =>
    evaluate(tables[key]!, facts),
};

describe('assessment lifecycle (increment 201)', () => {
  it('saves as a draft, sends for approval, or completes a no-approval template (A-4, A-7)', () => {
    expect(savedStatus(entry(), true)).toBe('draft');
    expect(savedStatus(entry(), false)).toBe('submitted');
    expect(savedStatus(entry({ noApproval: true }), false)).toBe('completed');
  });

  it('gates by program area and lists legacy templates only with instances (A-3, A-17)', () => {
    const ooh = entry({ programAreas: ['out-of-home'] });
    expect(offeredOn(ooh, ['in-home-services'])).toBe(false);
    expect(offeredOn(ooh, ['in-home-services', 'out-of-home'])).toBe(true);
    expect(offeredOn(entry(), [])).toBe(true);
    expect(listed(entry({ legacy: true }), 0)).toBe(false);
    expect(listed(entry({ legacy: true }), 1)).toBe(true);
    expect(listed(entry({ enabled: false }), 0)).toBe(false);
    expect(listed(entry({ enabled: false }), 2)).toBe(true);
  });

  it('takes timeframes by program area, else the catalogue (A-6)', async () => {
    expect(await timeframesOf(tx, defs, entry({ dueDays: 30 }), ['adoption', 'out-of-home'])).toEqual({
      dueDays: 30,
      reassessEveryMonths: 6,
    });
    expect(await timeframesOf(tx, defs, entry({ dueDays: 30 }), ['adoption'])).toEqual({
      dueDays: 30,
      reassessEveryMonths: 0,
    });
  });

  it('is due again N months after the last approved or completed instance (A-6)', () => {
    expect(addMonthsOn('2026-08-31', 6)).toBe('2027-02-28');
    const rows = [
      { status: 'approved', decidedAt: new Date('2026-03-10T15:00:00Z'), submittedAt: null },
      { status: 'returned', decidedAt: new Date('2026-09-01T15:00:00Z'), submittedAt: null },
      { status: 'completed', decidedAt: null, submittedAt: new Date('2026-05-02T15:00:00Z') },
    ];
    expect(reassessmentDueOn(rows, 6)).toBe('2026-11-02');
    expect(reassessmentDueOn(rows, 0)).toBeNull();
    expect(reassessmentDueOn([], 6)).toBeNull();
  });

  it('lists the catalogue with offered, count, last status and reassessment (A-2)', async () => {
    const entries: Record<string, CatalogueEntry> = {
      'cans-ohp': entry({ programAreas: ['out-of-home'], reassessEveryMonths: 6 }),
      legacy: entry({ template: 'legacy', legacy: true }),
    };
    const out = await catalogueFor(
      tx,
      { ...defs, entry: async (_t, k) => entries[k] ?? null },
      ['cans-ohp', 'legacy', 'unknown'],
      ['out-of-home'],
      [
        {
          template: 'cans-ohp',
          status: 'approved',
          decidedAt: new Date('2026-01-15T12:00:00Z'),
          submittedAt: null,
        },
      ],
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      offered: true,
      count: 1,
      lastStatus: 'approved',
      reassessOn: '2026-07-15',
    });
  });

  it('a copy keeps the answers but not signatures or stamped times (A-8)', () => {
    const form: FormDefinition = {
      key: 'syn',
      version: 1,
      sections: [
        {
          key: 's',
          label: 'S',
          fields: [
            { key: 'summary', label: 'Summary', type: 'textarea' },
            { key: 'sig', label: 'Signature', type: 'signature' },
            { key: 'at', label: 'Initiated', type: 'datetime', prefill: 'now' },
          ],
        },
      ],
    };
    expect(
      copiedAnswers(form, { summary: 'SYN', sig: 'data:image/png;base64,AA==', at: '2026-11-04T10:00' }),
    ).toEqual({
      summary: 'SYN',
    });
  });

  it('checks the attached documents and the required ones on submission (A-18)', async () => {
    const documents = {
      facts: async (_t: Tx, id: string) => ({ categoryKey: id === 'SYN-D1' ? 'court' : 'medical' }),
    };
    await expect(
      checkedDocuments(tx, defs, documents, {
        template: 'sila',
        documentIds: ['SYN-OTHER'],
        caseDocumentIds: ['SYN-D1'],
        draft: true,
      }),
    ).rejects.toThrow('Attach documents of this case only.');
    const required = {
      decide: async () => ({
        tableKey: 'assessment.required-documents',
        tableVersion: 1,
        matchedRuleIds: ['r'],
        outputs: [{ document: 'order', label: 'the court order', category: 'court', required: true }],
      }),
    };
    const input = {
      template: 'syn',
      documentIds: ['SYN-D2'],
      caseDocumentIds: ['SYN-D1', 'SYN-D2'],
      draft: false,
    };
    await expect(checkedDocuments(tx, required, documents, input)).rejects.toThrow(
      'Attach the required documents.',
    );
    expect(await checkedDocuments(tx, required, documents, { ...input, draft: true })).toEqual(['SYN-D2']);
    expect(
      await checkedDocuments(tx, required, documents, { ...input, documentIds: ['SYN-D1', 'SYN-D1'] }),
    ).toEqual(['SYN-D1']);
  });

  it('asks the supervisor for the status and, where configured, the reviewed date (A-10)', () => {
    expect(() => assertReview(entry(), {})).toThrow('Please Enter All Required Fields');
    expect(() => assertReview(entry({ reviewedDate: true }), { status: 'accepted' })).toThrow();
    expect(() => assertReview(entry({ reviewedDate: true }), { status: 'rejected' })).not.toThrow();
  });

  it('links an assessment to its case page with the instance open (A-13)', () => {
    expect(assessmentLink('casework.service-case', 'SYN-C', 'SYN-A')).toBe(
      '/app/casework/cases/SYN-C?assessment=SYN-A',
    );
    expect(assessmentLink('investigation.case', 'SYN-C', 'SYN-A')).toBe(
      '/app/investigation/cases/SYN-C?assessment=SYN-A',
    );
  });
});
