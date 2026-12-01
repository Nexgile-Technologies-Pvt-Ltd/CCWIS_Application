/** Increment 100 fixtures: a screened-out report in its override window, and a case with a late contact. */
import { CASE, REPORT_PENDING } from './fixtures-cps-ir';

const iso = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

export const REPORT_SCREENED_OUT = {
  ...REPORT_PENDING,
  id: '0199c000-0000-7000-8000-0000000000r9',
  reportNumber: 'IR-26-00009',
  status: 'screened-out',
  statusLabel: 'Screened out',
  decision: 'screen-out',
  availableActions: ['override-return', 'override-screen-in'],
  timers: [{ key: 'override-window', label: 'Override window closes · IR-26-00009', dueAt: iso(96) }],
};

export const CASE_OVERDUE = {
  ...CASE,
  id: '0199c000-0000-7000-8000-0000000000c9',
  caseNumber: 'CPS-26-00009',
  overduePrompt: { due: true, skipsLeft: 2 },
};

/** Increment 101: a completed case with a finding notice prepared and one sent. */
export const CASE_COMPLETED = {
  ...CASE,
  id: '0199c000-0000-7000-8000-0000000000c8',
  caseNumber: 'CPS-26-00008',
  status: 'completed',
  availableActions: [],
  notices: [
    {
      id: '0199c000-0000-7000-8000-0000000000n1',
      recipientType: 'maltreator',
      recipientName: 'SYN Parentcase',
      template: 'finding-maltreator',
      title: 'Notice of child protective services finding',
      body: 'Dear SYN Parentcase,\n\nThe finding about you is: Neglect: Indicated.',
      appealBy: '2026-12-15',
      preparedAt: iso(-2),
      sentOn: null,
      method: null,
    },
    {
      id: '0199c000-0000-7000-8000-0000000000n2',
      recipientType: 'mandated-reporter',
      recipientName: 'SYN Teacher',
      template: 'reporter-closed',
      title: 'Notice to reporter: investigation completed',
      body: 'Dear SYN Teacher,',
      appealBy: null,
      preparedAt: iso(-2),
      sentOn: iso(-1).slice(0, 10),
      method: 'mail',
    },
  ],
};
