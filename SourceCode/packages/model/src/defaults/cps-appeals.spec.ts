import { evaluate } from '@ccwis/engine-rules';
import { validateResponse } from '@ccwis/engine-forms';
import { describe, expect, it } from 'vitest';
import {
  APPEAL_CODE_TABLES,
  APPEAL_DECISION_FINDING,
  APPEAL_FORMS,
  APPEAL_STAGE_TABLE,
  APPEAL_STAGES,
  EXPUNGED_READ,
  EXPUNGED_RETAINED_TYPES,
  EXPUNGEMENT_OPTION,
} from './cps-appeals.js';
import { PRODUCT_DEFAULTS, ROLE_GRANTS } from './index.js';

const tables = new Map(PRODUCT_DEFAULTS.codeTables.map((t) => [t.key, t.values.map((v) => v.key)]));
const options = (t: string) => tables.get(t) ?? [];

describe('CPS appeals and expungement (increment 172)', () => {
  it('has the five configurable stages, each with a form whose code tables exist', () => {
    expect(options('appeal-stage')).toEqual([...APPEAL_STAGES]);
    for (const stage of APPEAL_STAGES) {
      const out = evaluate(APPEAL_STAGE_TABLE, { stage }).outputs[0]!;
      const form = APPEAL_FORMS.find((f) => f.key === out['form']);
      expect(form, stage).toBeDefined();
      const fields = form!.sections.flatMap((s) => s.fields);
      expect(fields.map((f) => f.key)).toContain(out['decisionField']);
      for (const f of fields) if (f.codeTable) expect(tables.has(f.codeTable), f.codeTable).toBe(true);
    }
  });

  it('shows a conditional field only when its trigger is answered (MAP-APL)', () => {
    const oah = APPEAL_FORMS.find((f) => f.key === 'cps-ir.appeal-stage.administrative-hearing')!;
    expect(validateResponse(oah, { hearingHeld: 'no', notHeldReason: 'syn-withdrawn' }, options)).toEqual([]);
    const court = APPEAL_FORMS.find((f) => f.key === 'cps-ir.appeal-stage.highest-court')!;
    const onGranted = court.sections[0]!.fields.filter(
      (f) => JSON.stringify(f.visibleWhen) === JSON.stringify({ field: 'certiorari', equals: 'granted' }),
    );
    expect(onGranted).toHaveLength(9);
  });

  it('a stage decision that is a finding changes the finding; others leave it', () => {
    const finding = (decision: string) =>
      evaluate(APPEAL_DECISION_FINDING, { decision }).outputs[0]!['finding'];
    expect(finding('unsubstantiated')).toBe('unsubstantiated');
    expect(finding('upheld')).toBe('');
    expect(finding('syn-dismissed')).toBe('');
  });

  it('expungement options: unnamed options set the finding; remove takes the maltreator off', () => {
    const effect = (action: string) => evaluate(EXPUNGEMENT_OPTION, { action }).outputs[0];
    expect(effect('change-to-unsubstantiated')).toEqual({
      finding: 'unsubstantiated',
      unnamed: true,
      removeMaltreator: false,
    });
    expect(effect('change-to-indicated-unnamed')).toMatchObject({ finding: 'indicated', unnamed: true });
    expect(effect('remove-maltreator')).toMatchObject({ removeMaltreator: true, unnamed: false });
    expect(effect('do-not-expunge')).toBeUndefined();
  });

  it('keeps no allegation type after expungement by default (Maryland rule is configuration)', () => {
    expect(evaluate(EXPUNGED_RETAINED_TYPES, { type: 'sexual-abuse' }).outputs[0]).toEqual({
      retained: false,
    });
  });

  it('no product role reads expunged records', () => {
    for (const [role, grants] of Object.entries(ROLE_GRANTS))
      expect(
        grants.map(([key]) => key),
        role,
      ).not.toContain(EXPUNGED_READ);
  });

  it('placeholder lists are marked synthetic', () => {
    for (const t of APPEAL_CODE_TABLES)
      for (const v of t.values)
        if (v.key.startsWith('syn-')) expect(v.label, `${t.key}.${v.key}`).toContain('SYN placeholder');
  });
});
