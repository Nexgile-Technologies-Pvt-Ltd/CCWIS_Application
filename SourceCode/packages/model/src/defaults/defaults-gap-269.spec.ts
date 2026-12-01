import { validateResponse } from '@ccwis/engine-forms';
import { evaluate } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { GAP_ACKNOWLEDGEMENTS } from './guardianship-269.js';
import { PRODUCT_DEFAULTS } from './index.js';

const form = () => PRODUCT_DEFAULTS.forms.find((f) => f.key === 'casework.gap-application')!;
const fields = () => form().sections.flatMap((s) => s.fields);

/** Increment 269 (GAP1-18…1-22, GAP1-44): the guardianship application's defaults. */
describe('increment 269 guardianship application defaults', () => {
  it('has the 17 acknowledgements in the video wording, each required, without state cites', () => {
    expect(form().version).toBe(3);
    expect(GAP_ACKNOWLEDGEMENTS).toHaveLength(17);
    const acks = fields().filter((f) => GAP_ACKNOWLEDGEMENTS.some(([k]) => k === f.key));
    expect(acks).toHaveLength(17);
    expect(acks.every((f) => f.required && f.type === 'checkbox')).toBe(true);
    expect(acks[0]!.label).toContain('as state rules define');
    expect(acks[14]!.label).toContain('as state rules define');
    expect(JSON.stringify(form())).not.toMatch(/COMAR|LDSS|\bDSS\b/);
  });

  it('shows the right to appeal and needs one of the two applicant boxes', () => {
    const appeal = fields().find((f) => f.key === 'rightToAppeal')!;
    expect(appeal).toMatchObject({ type: 'guidance' });
    expect(appeal.text).toContain('contested case hearing');
    const keys = (answers: Record<string, unknown>) =>
      validateResponse(form(), answers as never, (t) =>
        t === 'gap-guardian-relationship' ? ['maternal-uncle'] : [],
      ).map((p) => p.field);
    expect(keys({})).toContain('approvedResourceParent');
    expect(keys({ approvedKinshipPlacement: true })).not.toContain('approvedResourceParent');
    expect(keys({})).toEqual(
      expect.arrayContaining(['primarySignedOn', 'directorSignedOn', 'planningMeetingOn']),
    );
    expect(keys({})).not.toContain('secondarySignedOn');
  });

  it('lists the maternal and paternal relationships and the structures that allow guardianship', () => {
    const table = PRODUCT_DEFAULTS.codeTables.find((t) => t.key === 'gap-guardian-relationship')!;
    expect(table.values.map((v) => v.label)).toEqual(
      expect.arrayContaining(['Maternal Uncle', 'Maternal Aunt', 'Paternal Grandmother']),
    );
    const rule = PRODUCT_DEFAULTS.rules.find((r) => r.key === 'casework.gap-placement-structures')!;
    expect(
      evaluate(rule, { structure: 'relative-foster-care', setting: 'foster-family-relative' }).outputs[0],
    ).toEqual({ allowed: true });
    expect(evaluate(rule, { structure: 'group-home', setting: 'group-home-staff' }).outputs[0]).toEqual({
      allowed: false,
    });
  });
});
