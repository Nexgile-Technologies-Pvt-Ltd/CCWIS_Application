import { evaluate } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { PRODUCT_DEFAULTS } from './index.js';

const rule = (key: string) => PRODUCT_DEFAULTS.rules.find((r) => r.key === key)!;
const codes = (key: string) => PRODUCT_DEFAULTS.codeTables.find((t) => t.key === key)!.values;

/** Increment 267 (ADP1-24, ADP1-27, ADP4-7, GAP2-32; defect D12): court values and tables. */
describe('increment 267 court defaults', () => {
  it('has the custody values the guardianship and adoption walks use', () => {
    const labels = codes('custodian-type').map((v) => v.label);
    for (const l of [
      'Custody and Guardianship to Relative',
      'Custody and Guardianship to Non-Relative',
      'Custody to Mother',
      'Custody to Father',
      'Custody to Relative',
      'Final Decree of Adoption',
      'Guardianship to the agency',
      'Committed to the agency',
      'Shelter care order to agency',
      'Co-committed to the agency and the juvenile services agency',
    ])
      expect(labels).toContain(l);
  });

  it('names who holds every custody value; a person custody needs the custodian', () => {
    const holder = (custodian: string) => evaluate(rule('court.custodian-holder'), { custodian }).outputs[0];
    for (const { key } of codes('custodian-type'))
      expect(['agency', 'other-agency', 'person', 'none'], key).toContain(holder(key)?.['holder']);
    expect(holder('committed-agency')).toEqual({ holder: 'agency', nameRequired: false });
    expect(holder('custody-guardianship-relative')).toEqual({ holder: 'person', nameRequired: true });
    expect(holder('final-decree-adoption')).toEqual({ holder: 'person', nameRequired: true });
    expect(holder('committed-juvenile')).toEqual({ holder: 'other-agency', nameRequired: false });
    expect(holder('relative')).toEqual({ holder: 'person', nameRequired: false });
  });

  it('opens the TPR detail for TPR Granted and Denied only', () => {
    const decision = (outcome: string) =>
      evaluate(rule('court.tpr-detail-prompt'), { outcome }).outputs[0]?.['decision'];
    expect(decision('tpr-granted')).toBe('granted');
    expect(decision('tpr-denied')).toBe('denied');
    expect(decision('custody-guardianship')).toBe('');
  });

  it('pre-sets contested from the hearing type', () => {
    const contested = (hearingType: string) =>
      evaluate(rule('court.tpr-contested'), { hearingType }).outputs[0]?.['contested'];
    expect(contested('tpr-guardianship-uncontested')).toBe('no');
    expect(contested('tpr-guardianship-contested')).toBe('yes');
    expect(contested('review')).toBe('');
  });

  it('every hearing outcome gives an order type', () => {
    for (const { key } of codes('hearing-outcome'))
      expect(
        evaluate(rule('court.hearing-outcome'), { outcome: key }).outputs[0]?.['orderType'],
        key,
      ).not.toBe('');
  });

  it('lists the hearing types the walks show', () => {
    const labels = codes('hearing-type').map((v) => v.label);
    expect(labels).toEqual(
      expect.arrayContaining(['Dependency review', 'Adjudication/Disposition', 'Appeal hearing']),
    );
  });
});
