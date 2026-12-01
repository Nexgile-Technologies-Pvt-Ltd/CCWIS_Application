import type { KpiRowTile, Tone } from '@ccwis/design/angular';

/**
 * Increment 253 (look kit rollout): the assessments on a CPS case by status, as the kit's tinted
 * figures, and each status's pill tone. Counts come from the case view's own assessments; the
 * labels are the `assessment-status` vocabulary (increment 201), so nothing is invented.
 */
const TONE: Readonly<Record<string, Tone>> = {
  draft: 'neutral',
  submitted: 'info',
  returned: 'warning',
  approved: 'success',
  completed: 'success',
};

/** The status pill's tone; the words carry the meaning. */
export const assessmentTone = (status: string): Tone => TONE[status] ?? 'neutral';

/** Total, drafts, in review, returned and approved or completed. */
export function assessmentFigures(
  items: readonly { status: string }[],
  label: (status: string) => string,
): KpiRowTile[] {
  const count = (...s: string[]) => items.filter((a) => s.includes(a.status)).length;
  const returned = count('returned');
  return [
    { key: 'all', label: 'On this case', value: items.length, tone: 'info', icon: 'assessment' },
    { key: 'draft', label: label('draft'), value: count('draft'), tone: 'neutral', icon: 'edit' },
    {
      key: 'submitted',
      label: label('submitted'),
      value: count('submitted'),
      tone: 'info',
      icon: 'schedule',
    },
    {
      key: 'returned',
      label: label('returned'),
      value: returned,
      tone: returned ? 'warning' : 'neutral',
      icon: 'undo',
    },
    {
      key: 'approved',
      label: `${label('approved')} or ${label('completed').toLowerCase()}`,
      value: count('approved', 'completed'),
      tone: 'success',
      icon: 'check_circle',
    },
  ];
}
