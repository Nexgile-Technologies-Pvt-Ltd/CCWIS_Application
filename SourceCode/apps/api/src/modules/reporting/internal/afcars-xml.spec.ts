import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { deriveAfcarsRecord } from './afcars-derive.js';
import { buildAfcarsXml } from './afcars-xml.js';
import { child, ctx } from './afcars.fixture.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const xsd = fs.readFileSync(
  path.resolve(here, '../../../../../../spec-data/afcars/schema_ooh.xsd'),
  'utf8',
);

/** Element names in the XSD, in document order, inside a named complex type or element. */
function sequenceOf(container: RegExp): string[] {
  const start = xsd.search(container);
  const body = xsd.slice(start);
  const end = body.search(
    /<\/xs:sequence>\s*<\/xs:complexType>\s*(<\/xs:element>\s*<\/xs:sequence>|<xs:complexType name|$)/,
  );
  return [...body.slice(0, end > 0 ? end : undefined).matchAll(/<xs:element name="([^"]+)"/g)].map(
    (m) => m[1]!,
  );
}

/** The direct children of the first <tag> element in the XML, in order. */
function childrenOf(xml: string, tag: string): string[] {
  const start = xml.lastIndexOf('\n', xml.indexOf(`<${tag}>`)) + 1;
  const lines = xml.slice(start).split('\n');
  const indent = (lines[0]!.match(/^ */)?.[0].length ?? 0) + 2;
  const out: string[] = [];
  for (const line of lines.slice(1)) {
    const spaces = line.match(/^ */)?.[0].length ?? 0;
    if (spaces < indent) break;
    if (spaces === indent) {
      const m = /^ *<([A-Za-z0-9_]+)/.exec(line);
      if (m && !line.trimStart().startsWith('</')) out.push(m[1]!);
    }
  }
  return out;
}

const build = () =>
  buildAfcarsXml({
    agencyCode: '27',
    localAgency: '27999',
    reportMonth: '2026-09',
    tribeCode: () => null,
    records: [{ recordNumber: 'SYN0000000000000001', elements: deriveAfcarsRecord(child(), ctx).elements }],
  });

describe('AFCARS 2020 XML file (increment 57)', () => {
  it('uses only element names the XSD defines', () => {
    const { xml } = build();
    const known = new Set([...xsd.matchAll(/<xs:element name="([^"]+)"/g)].map((m) => m[1]!));
    const used = new Set([...xml.matchAll(/<([A-Za-z0-9_]+)>/g)].map((m) => m[1]!));
    expect([...used].filter((t) => !known.has(t))).toEqual([]);
    expect(xml).toContain('<acf:data xmlns:acf="http://www.acf.hhs.gov">');
    expect(xml).toContain('<E1_title_iv_agency>27</E1_title_iv_agency>');
    expect(xml).toContain('<E2_report_date>202609</E2_report_date>');
  });

  it("writes the record's and the removal's elements in the XSD's order", () => {
    const { xml } = build();
    const record = sequenceOf(/<xs:element name="record" minOccurs/).filter((n) => n !== 'record');
    const topLevel = record.filter((n) => childrenOf(xml, 'record').includes(n));
    expect(topLevel.length).toBeGreaterThan(40);
    expect(childrenOf(xml, 'record')).toEqual(topLevel);
    const removal = sequenceOf(/<xs:complexType name="removal_2020">/);
    expect(childrenOf(xml, 'removal_2020')).toEqual(removal);
  });

  it('carries the bulletin codes for the derived options', () => {
    const { xml, problems } = build();
    const value = (tag: string) => new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(xml)?.[1];
    expect(value('E4_child_record_number')).toBe('SYN0000000000000001');
    expect(value('E5_date_of_birth')).toBe('20190303');
    expect(value('E6_sex')).toBe('2');
    expect(value('E14_child_race_asian')).toBe('1');
    expect(value('E17_child_race_white')).toBe('1');
    expect(value('E15_child_race_black')).toBe('0');
    expect(value('E23_health_conditions')).toBe('2');
    expect(value('E35_school_enrollment')).toBe('2');
    expect(value('E36_school_highest_completed')).toBe('2');
    expect(value('E69_removal_date')).toBe('20260501');
    expect(value('E71_removal_environment')).toBe('1');
    expect(value('E77_neglect')).toBe('1');
    expect(value('E83_caretaker_drug_use')).toBe('1');
    expect(value('E74_physical_abuse')).toBe('0');
    expect(value('E113_foster_family_home')).toBe('1');
    expect(value('E117_relative_foster_family')).toBe('1');
    expect(value('E123_marital_status_of_foster_parents')).toBe('1');
    expect(value('E124_relationship_to_foster_parents')).toBe('1');
    expect(value('E125_foster_parent1_birth_year')).toBe('1980');
    expect(value('E135_foster_parent1_sex')).toBe('2');
    expect(value('E146_foster_parent2_sex')).toBe('1');
    expect(value('E148_permanency_plan_type')).toBe('1');
    expect(value('E152_case_worker_visit_location')).toBe('1');
    expect(value('E155_exit_reason')).toBe('9');
    // (b)(17) financial assistance is not derived yet, so the file lists it as a problem.
    expect(problems.map((p) => p.tag)).toContain('E46_support_assistance');
    expect(problems.every((p) => p.recordNumber === 'SYN0000000000000001')).toBe(true);
  });
});
