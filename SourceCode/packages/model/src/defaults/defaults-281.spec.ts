import { missingRequired } from '@ccwis/engine-forms';
import { evaluate } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { PRODUCT_DEFAULTS } from './index.js';

const rules = (key: string) => PRODUCT_DEFAULTS.rules.find((r) => r.key === key)!;
const form = (key: string) => PRODUCT_DEFAULTS.forms.find((f) => f.key === key)!;

/** Increment 281: the adoption planning sub-steps and the planning approval. */
describe('increment 281 adoption planning defaults', () => {
  it('planning form v3 adds the significant emotional ties grid', () => {
    const planning = form('casework.adoption-planning');
    expect(planning.version).toBe(3);
    const ties = planning.sections.find((s) => s.key === 'ties')!;
    const grid = ties.fields.find((f) => f.key === 'significantTies')!;
    expect(grid.type).toBe('grid');
    expect(grid.columns!.map((c) => c.key)).toEqual([
      'source',
      'providerId',
      'providerExternalId',
      'placementStructure',
      'name',
      'relationship',
      'importance',
    ]);
    expect(PRODUCT_DEFAULTS.codeTables.find((t) => t.key === 'emotional-tie-source')!.values).toHaveLength(2);
  });

  it("disclosure checklist v3 has the video's 20 items, generic wording and the documents list", () => {
    const d = form('casework.adoption-disclosure');
    expect(d.version).toBe(3);
    const items = d.sections.find((s) => s.key === 'checklist')!.fields.filter((f) => f.type === 'radio');
    expect(items).toHaveLength(20);
    expect(items[0]!.label).toBe(
      'Explain to the family that the child being placed may have undiagnosed mental, physical, or emotional problem',
    );
    expect(items[17]!.label).toBe("Provided reasons and the date the child came into the agency's custody");
    expect(items.every((f) => f.requiredMessage === 'Please select Yes/No')).toBe(true);
    const all = d.sections.flatMap((s) => s.fields.map((f) => f.key));
    expect(all).toContain('documentsList');
    // 20 items + creation date + disclosed to + worker are required to submit.
    expect(missingRequired(d, {})).toHaveLength(23);
  });

  it('five sub-steps; the applicable child assessment is not required by default (Q5)', () => {
    const out = evaluate(rules('casework.adoption-planning-complete'), { program: 'adoption' }).outputs;
    expect(out.map((o) => o['label'])).toEqual([
      'Adoption efforts',
      'Emotional ties',
      'Narrative',
      'Applicable child assessment',
      'Disclosure checklist',
    ]);
    expect(out.find((o) => o['subStep'] === 'aca')).toMatchObject({
      required: 0,
      condition: '@aca-approved',
    });
    expect(out.filter((o) => o['required'] === 1)).toHaveLength(4);
  });

  it('the planning approval completes the adoption planning stop', () => {
    const table = rules('casework.adoption-stop-order');
    // Increment 282 made it v3 (break the link waits for the subsidy); the planning row is v2's.
    expect(table.version).toBe(3);
    const stop = evaluate(table, { program: 'adoption' }).outputs.find(
      (o) => o['stop'] === 'adoption-planning',
    );
    expect(stop).toMatchObject({ complete: 'planning-approved', requires: 'tpr-recommendation' });
  });

  it('three planning notices; the resource-home one lists the resource-home settings', () => {
    const out = evaluate(rules('casework.adoption-planning-notices'), { program: 'adoption' }).outputs;
    expect(out.map((o) => o['notice'])).toEqual(['resource-home', 'reasonable-efforts', 'emotional-ties']);
    expect(String(out[0]!['settings'])).toContain('pre-adoptive-home');
  });
});
