import type { CaseView } from '../../core/api/cps-types';
import type { CodeLabels } from '../../shared/labels';

/** Labels the print needs: a code table value's label, and a date and time. */
export interface PrintLabels {
  label(table: string, key: string): string;
  date(iso: string | null | undefined): string;
}

/** Time left to a due date ("4 days 23 h left") or past it ("26 min overdue"), for the case banner. */
export function timeLeft(dueAt: string | null | undefined, now = Date.now()): string {
  if (!dueAt) return '';
  const ms = Date.parse(dueAt) - now;
  const mins = Math.floor(Math.abs(ms) / 60_000);
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  const m = mins % 60;
  const span = d ? `${d} day${d === 1 ? '' : 's'} ${h} h` : h ? `${h} h ${m} min` : `${m} min`;
  return ms >= 0 ? `${span} left` : `${span} overdue`;
}

/**
 * CJAMS investigation summary report (increment 109): the case on one printable page — the case,
 * people, allegations with findings, contacts, assessments and the disposition. It opens alone in a
 * new window and prints; every value is set as text, never as HTML.
 */
export function printCaseSummary(c: CaseView, l: PrintLabels): void {
  const w = window.open('', '_blank');
  if (!w) return;
  const doc = w.document;
  doc.title = `Investigation summary · ${c.caseNumber}`;
  const add = (tag: string, text: string, parent: HTMLElement = doc.body) => {
    const el = doc.createElement(tag);
    el.textContent = text;
    parent.append(el);
    return el;
  };
  const name = (personId: string | null | undefined) => {
    const p = c.participants.find((x) => x.personId === personId)?.person;
    return p ? `${p.givenName} ${p.familyName}` : '—';
  };
  const table = (head: string[], rows: string[][]) => {
    const t = doc.createElement('table');
    t.border = '1';
    t.cellPadding = '4';
    t.style.borderCollapse = 'collapse';
    const hr = doc.createElement('tr');
    for (const h of head) add('th', h, hr);
    t.append(hr);
    for (const r of rows) {
      const tr = doc.createElement('tr');
      for (const cell of r) add('td', cell, tr);
      t.append(tr);
    }
    if (!rows.length) {
      const tr = doc.createElement('tr');
      (add('td', 'None recorded.', tr) as HTMLTableCellElement).colSpan = head.length;
      t.append(tr);
    }
    doc.body.append(t);
  };

  add('h1', `Investigation summary · ${c.caseNumber}`);
  add(
    'p',
    `${c.caseLabel} · ${c.statusLabel} · opened ${l.date(c.startedAt)}` +
      (c.completedAt ? ` · completed ${l.date(c.completedAt)}` : '') +
      ` · report ${c.report.reportNumber} received ${l.date(c.report.receivedAt)}`,
  );
  add('p', `Worker: ${c.worker.name} · Supervisor: ${c.supervisor.name}`);
  add(
    'p',
    `Disposition: ${
      !c.sections.findings
        ? 'No finding (family assessment)'
        : c.disposition
          ? l.label('finding', c.disposition)
          : 'Not yet'
    }`,
  );
  if (c.report.narrative) {
    add('h2', 'Reason for the report');
    add('p', c.report.narrative);
  }
  add('h2', 'People');
  table(
    ['Name', 'Roles', 'Date of birth'],
    c.participants.map((p) => [
      name(p.personId),
      p.roles.map((r) => l.label('participant-role', r)).join(', '),
      p.person?.birthDate ?? '—',
    ]),
  );
  add('h2', 'Allegations and findings');
  table(
    ['Alleged victim', 'Alleged maltreator', 'Maltreatment', 'Finding', 'Rationale'],
    c.allegations.map((a) => [
      name(a.victimPersonId),
      name(a.maltreatorPersonId),
      l.label('maltreatment-type', a.type),
      a.finding ? `${l.label('finding', a.finding.finding)} (${a.finding.findingDate})` : 'Not yet',
      a.finding?.rationale ?? '',
    ]),
  );
  add('h2', 'Contacts');
  table(
    ['When', 'Type', 'People', 'Narrative'],
    c.contacts.map((x) => [
      l.date(x.occurredAt),
      l.label('contact-type', x.type),
      x.participantPersonIds.map(name).join(', '),
      x.narrative,
    ]),
  );
  add('h2', 'Assessments');
  table(
    ['Assessment', 'Child', 'Result', 'Status', 'Recorded'],
    c.assessments.map((a) => [
      l.label('assessment-type', a.type),
      a.childPersonId ? name(a.childPersonId) : '—',
      a.result ?? '—',
      a.status,
      l.date(a.createdAt),
    ]),
  );
  add('p', `Printed ${l.date(new Date(Date.now()).toISOString())}.`).style.marginTop = '2rem';
  w.print();
}

/** Loads the labels the summary needs, then prints it (the CPS case page's Print button). */
export async function printCase(
  c: CaseView | null | undefined,
  codes: CodeLabels,
  dateTime: (iso: string) => string,
): Promise<void> {
  if (!c) return;
  await codes.load('finding', 'participant-role', 'maltreatment-type', 'contact-type', 'assessment-type');
  printCaseSummary(c, { label: (t, k) => codes.label(t, k), date: (iso) => (iso ? dateTime(iso) : '—') });
}

/** When a case timer is due, or "—"; with the countdown (increment 109, CJAMS timer chips). */
export function timerDueText(
  timers: readonly { key: string; dueAt: string }[],
  key: string,
  countdown: boolean,
  format: (iso: string) => string,
): string {
  const t = timers.find((x) => x.key === key);
  if (!t) return '—';
  return countdown ? `${format(t.dueAt)} · ${timeLeft(t.dueAt)}` : format(t.dueAt);
}
