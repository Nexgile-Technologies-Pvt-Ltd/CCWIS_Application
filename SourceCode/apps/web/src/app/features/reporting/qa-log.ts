import type { CcwisApi } from '../../core/api/ccwis-api';
import type { OutcomeRating } from './qa-types';

interface LogView {
  cycle: Record<string, unknown>;
  reviews: {
    caseNumber: string;
    status: string;
    reviewer: string | null;
    submittedAt: string | null;
    completedAt: string | null;
    decidedBy: string | null;
    outcome: string | null;
    outcomeRatings: Record<string, OutcomeRating> | null;
    answers: Record<string, unknown> | null;
  }[];
}

/**
 * The cycle's audit log as a CSV file (increments 52, 163): the criteria, period, instrument and
 * seed, then one row per review with its reviewer, approver, outcome ratings and answers.
 */
export async function exportCycleLog(api: CcwisApi, cycleId: string): Promise<void> {
  const log = await api.reportingGet<LogView>(`qa/cycles/${cycleId}/log`);
  const keys = [...new Set(log.reviews.flatMap((r) => Object.keys(r.answers ?? {})))];
  const outcomes = [...new Set(log.reviews.flatMap((r) => Object.keys(r.outcomeRatings ?? {})))];
  const cell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const c = log.cycle;
  const lines = [
    [
      'cycle',
      'seed',
      'pool size',
      'sample size',
      'sampled at',
      'period from',
      'period to',
      'instrument',
      'criteria',
    ]
      .map(cell)
      .join(','),
    [
      c['name'],
      c['seed'],
      c['poolSize'],
      c['sampleSize'],
      c['sampledAt'],
      c['periodFrom'],
      c['periodTo'],
      c['instrumentKey'] ? `${String(c['instrumentKey'])} v${String(c['instrumentVersion'])}` : '',
      JSON.stringify(c['criteria']),
    ]
      .map(cell)
      .join(','),
    '',
    [
      'case',
      'status',
      'reviewer',
      'submitted at',
      'approved at',
      'approved by',
      'outcome',
      ...outcomes,
      ...keys,
    ]
      .map(cell)
      .join(','),
    ...log.reviews.map((r) =>
      [
        r.caseNumber,
        r.status,
        r.reviewer,
        r.submittedAt,
        r.completedAt,
        r.decidedBy,
        r.outcome,
        ...outcomes.map((o) => r.outcomeRatings?.[o]?.rating),
        ...keys.map((k) => r.answers?.[k]),
      ]
        .map(cell)
        .join(','),
    ),
  ];
  const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `qa-cycle-${cycleId}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
