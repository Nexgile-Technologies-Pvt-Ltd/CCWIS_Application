import { NYTD_ELEMENTS } from '@ccwis/model';

/**
 * The NYTD file as XML (45 CFR 1356.83(a)–(b), (g); increment 159). Pure.
 *
 * ACF's NYTD XML schema (XSD) is not in docs/references, so this structure is generated from the
 * regulation's element list and invents no element names: every value is an `<element>` carrying
 * its 1356.83(g) number, its citation and the regulation's heading. The file must be mapped to and
 * validated against ACF's XSD before it is transmitted (open question Q159-1); until then it is the
 * reviewable form of the file, and transmission stays manual (as AFCARS).
 */
export interface NytdXmlRecord {
  readonly recordNumber: string;
  readonly populations: readonly string[];
  readonly elements: Readonly<Record<string, string | null>>;
}
export interface NytdXmlInput {
  readonly agencyCode: string;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly records: readonly NytdXmlRecord[];
}

const esc = (v: string) =>
  v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The federal fiscal year and half of the period: A is October–March, B is April–September. */
export function periodCode(periodStart: string): string {
  const [y, m] = periodStart.split('-').map(Number) as [number, number];
  return m === 10 ? `${y + 1}A` : `${y}B`;
}

export function buildNytdXml(input: NytdXmlInput): string {
  const out = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!-- NYTD data file (45 CFR 1356.83). Structure generated from the element list of 1356.83(g);',
    "     validate against ACF's NYTD XML schema before transmission. -->",
    `<nytd_file state="${esc(input.agencyCode)}" report_period="${periodCode(input.periodStart)}" period_start="${input.periodStart}" period_end="${input.periodEnd}" records="${input.records.length}">`,
  ];
  for (const r of input.records) {
    out.push(`  <record number="${esc(r.recordNumber)}" populations="${esc(r.populations.join(' '))}">`);
    for (const e of NYTD_ELEMENTS) {
      const value = r.elements[String(e.n)];
      const attrs = `number="${e.n}" cfr="${e.cite}" name="${esc(e.label)}"`;
      out.push(
        value === null || value === undefined || value === ''
          ? `    <element ${attrs}/>`
          : `    <element ${attrs}>${esc(value)}</element>`,
      );
    }
    out.push('  </record>');
  }
  out.push('</nytd_file>');
  return out.join('\n');
}
