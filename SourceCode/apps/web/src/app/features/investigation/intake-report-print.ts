import type { CaseView } from '../../core/api/cps-types';
import type { CodeLabels } from '../../shared/labels';
import type { PrintLabels } from './case-print';

/**
 * Increment 153 (CJAMS DECISION tab "CPS INTAKE REPORT", v1 @69m54s): the intake the case came from,
 * printable from the case — the report, the reporter, the narrative, the people and the allegations
 * as reported. The video shows the button, not the report, so the content is the intake summary the
 * case already holds (open question Q-153-5). It opens alone in a new window and prints; every value
 * is set as text, never as HTML.
 */
export function printIntakeReportWith(c: CaseView, l: PrintLabels): void {
  const w = window.open('', '_blank');
  if (!w) return;
  const doc = w.document;
  const s = c.intakeSummary;
  doc.title = `CPS intake report · ${c.report.reportNumber}`;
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
    doc.body.append(t);
  };

  add('h1', `CPS intake report · ${c.report.reportNumber}`);
  add(
    'p',
    `Received ${l.date(c.report.receivedAt)}` +
      (s?.channel ? ` · ${l.label('report-channel', s.channel)}` : '') +
      ` · case ${c.caseNumber}`,
  );
  if (s?.reporter) {
    const r = s.reporter;
    add('h2', 'Reporter');
    add(
      'p',
      [r.name, r.role, r.organization, r.phone, r.email, r.address].filter(Boolean).join(' · ') || '—',
    );
  }
  add('h2', 'Narrative');
  add('p', s?.narrative ?? c.report.narrative ?? '—');
  add('h2', 'Persons involved');
  table(
    ['Name', 'Role(s)', 'Date of birth', 'Head of household'],
    c.participants.map((p) => [
      name(p.personId),
      p.roles.map((r) => l.label('participant-role', r)).join(', '),
      p.person?.birthDate ?? '—',
      s?.headOfHouseholdPersonId === p.personId ? 'Yes' : '',
    ]),
  );
  add('h2', 'Allegations');
  table(
    ['Alleged victim', 'Maltreatment type', 'Alleged maltreator'],
    c.allegations.map((a) => [
      name(a.victimPersonId),
      l.label('maltreatment-type', a.type),
      name(a.maltreatorPersonId),
    ]),
  );
  add('p', `Printed ${l.date(new Date(Date.now()).toISOString())}.`).style.marginTop = '2rem';
  w.print();
}

/** Loads the labels the report needs, then prints it. */
export async function printIntakeReport(
  c: CaseView | null | undefined,
  codes: CodeLabels,
  dateTime: (iso: string) => string,
): Promise<void> {
  if (!c) return;
  await codes.load('participant-role', 'maltreatment-type', 'report-channel');
  printIntakeReportWith(c, {
    label: (t, k) => codes.label(t, k),
    date: (iso) => (iso ? dateTime(iso) : '—'),
  });
}
