import type { IveReport } from '../../core/api/eligibility-types';

/**
 * Increment 188 (IVE-FC-62; FD 11 img1, img31, img18): a IV-E worksheet opens alone in a new window
 * and prints (or saves as PDF from the print dialog), as the assessment print of increment 147. The
 * report is built from text nodes only; nothing from the record is parsed as HTML.
 */
export function printReport(report: IveReport): void {
  const w = window.open('', '_blank');
  if (!w) return;
  const doc = w.document;
  doc.title = report.title;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) => {
    const node = doc.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const style = el('style');
  style.textContent = [
    'body { font-family: system-ui, sans-serif; margin: 1.5rem; }',
    'table { border-collapse: collapse; margin: 0.5rem 0 1rem; width: 100%; }',
    'th, td { border: 1px solid currentColor; padding: 0.25rem 0.5rem; text-align: left; vertical-align: top; }',
    'dl { display: grid; grid-template-columns: max-content 1fr; gap: 0.2rem 1rem; }',
    'dt { font-weight: 600; } dd { margin: 0; }',
  ].join('\n');
  doc.head.append(style);
  const pairs = (rows: readonly { label: string; value: string }[]) => {
    const dl = el('dl');
    for (const r of rows) dl.append(el('dt', r.label), el('dd', r.value));
    return dl;
  };
  doc.body.append(el('h1', report.title), pairs(report.header));
  for (const s of report.sections) {
    doc.body.append(el('h2', s.heading));
    if (s.rows) doc.body.append(pairs(s.rows));
    if (s.table) {
      const table = el('table');
      const head = el('tr');
      for (const c of s.table.columns) {
        const th = el('th', c);
        th.setAttribute('scope', 'col');
        head.append(th);
      }
      table.append(head);
      for (const r of s.table.rows) {
        const tr = el('tr');
        for (const v of r) tr.append(el('td', v));
        table.append(tr);
      }
      if (!s.table.rows.length) {
        const tr = el('tr');
        const td = el('td', 'None recorded');
        td.colSpan = s.table.columns.length;
        tr.append(td);
        table.append(tr);
      }
      doc.body.append(table);
    }
  }
  w.focus();
  w.print();
}
