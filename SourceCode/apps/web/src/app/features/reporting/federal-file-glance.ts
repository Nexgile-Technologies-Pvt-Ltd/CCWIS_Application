import type { StripItem, WidgetAlert } from '@ccwis/design/angular';
import type { GlanceTimer } from '../../shared/record-glance';

/** What the rail reads from an AFCARS or NYTD file view. */
export interface GlanceFile {
  readonly status: string;
  readonly meetsStandard: boolean;
  readonly decisionNote: string | null;
  readonly elementSummary: readonly { withinThreshold: boolean; applicable: number }[];
  readonly dueOn?: string | null;
  readonly participation?: readonly { met: boolean }[];
}

/** Section ids of the file page each figure opens. */
export interface FileSections {
  readonly quality: string;
  readonly records: string;
  readonly participation?: string;
  readonly gaps?: string;
}

const SENT = ['approved', 'superseded'];

/**
 * Increment 196: the right rail of a federal file (AFCARS, NYTD), from the file view the page already
 * loads: elements over the threshold, records to correct, participation, what is not collected and
 * the due date. No server behaviour.
 */
export function fileFigures(
  f: GlanceFile,
  toCorrect: number,
  ids: FileSections,
  notCollected?: number,
): StripItem[] {
  const applicable = f.elementSummary.filter((e) => e.applicable > 0);
  const over = applicable.filter((e) => !e.withinThreshold).length;
  const below = (f.participation ?? []).filter((p) => !p.met).length;
  return [
    {
      key: ids.quality,
      label: 'Elements over',
      value: over,
      tone: over ? 'error' : 'success',
      icon: over ? 'error' : 'check_circle',
      hint: `of ${applicable.length} applicable`,
      action: true,
    },
    {
      key: ids.records,
      label: 'To correct',
      value: toCorrect,
      tone: toCorrect ? 'warning' : 'success',
      icon: 'edit_note',
      action: true,
    },
    ...(ids.participation && f.participation
      ? [
          {
            key: ids.participation,
            label: 'Groups below',
            value: below,
            tone: below ? ('warning' as const) : ('success' as const),
            icon: 'groups',
            action: true,
          },
        ]
      : []),
    ...(ids.gaps && notCollected !== undefined
      ? [
          {
            key: ids.gaps,
            label: 'Not collected',
            value: notCollected,
            tone: 'neutral' as const,
            icon: 'block',
            action: true,
          },
        ]
      : []),
  ];
}

export function fileAlerts(f: GlanceFile): WidgetAlert[] {
  return [
    ...(f.meetsStandard
      ? []
      : [
          {
            key: 'std',
            tone: 'error' as const,
            title: 'Standard not met yet',
            detail: 'Correct the records before sending',
          },
        ]),
    ...(f.status === 'returned'
      ? [{ key: 'returned', tone: 'warning' as const, title: 'Sent back by the approver', icon: 'undo' }]
      : []),
    ...(f.decisionNote
      ? [{ key: 'note', tone: 'info' as const, title: 'The approver left a note', icon: 'comment' }]
      : []),
  ];
}

/** The file's due date as a "Coming due" entry until it is approved. */
export function fileTimers(f: GlanceFile): GlanceTimer[] | null {
  return f.dueOn && !SENT.includes(f.status) ? [{ key: 'due', label: 'Transmission', dueAt: f.dueOn }] : null;
}
