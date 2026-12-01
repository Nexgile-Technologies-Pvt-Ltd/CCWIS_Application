import { describe, expect, it } from 'vitest';
import type { RemovalView } from '../../core/api/ccwis-api';
import {
  blankForm,
  diagnosedAnswer,
  disabilityBody,
  formFromRemoval,
  missingFields,
  reasonAsked,
  removalBody,
  resetNeedsConfirm,
  resetToNo,
  withDefaultAnswers,
} from './removal-form-model';

/** Increment 242 (spec part B, B4): the removal form's pure rules (synthetic data). */
const ctx = {
  childCount: 1,
  asking: ['emergent-no-efforts'],
  conditionKeys: ['adhd', 'autism'],
  needsNoUnsafeReason: false,
};
const complete = () => ({
  ...blankForm(),
  placedOnEntry: 'kinship-home',
  answers: withDefaultAnswers(['neglect', 'runaway'], { neglect: 'applies' }),
  primaryAddress: '1 SYN Street, Demo City',
  primaryAddressVerified: 'yes' as const,
  made: ['child-care'],
  circumstances: 'SYN: the child was found alone at home.',
  diagnosed: 'none-apply',
  conditions: { adhd: 'no' as const, autism: 'no' as const },
  shelterCompleted: 'no' as const,
});

describe('the B4 removal form', () => {
  it('every circumstance defaults to Does not Apply, keeping answers given', () => {
    expect(withDefaultAnswers(['a', 'b'], { b: 'applies' })).toEqual({ a: 'does-not-apply', b: 'applies' });
  });

  it('a complete form misses nothing; an empty one lists the starred fields', () => {
    expect(missingFields(complete(), ctx)).toEqual([]);
    const labels = missingFields(blankForm(), { ...ctx, childCount: 0 }).map((m) => m.label);
    expect(labels).toEqual([
      'Tick the children to remove',
      'Where is the child going to be placed on entry?',
      'Circumstances At Removal (at least one Applies)',
      'Address of Primary Caregiver',
      'Address Verified',
      'Reasonable efforts made to prevent child removal',
      'Narrative (at least 10 characters)',
      'Does the child have a health, behavioral, or mental health condition diagnosed?',
      'Shelter Authorization completed?',
    ]);
  });

  it('the emergent-nature answer asks the reason; Yes shelter asks Completed by on its own tab', () => {
    const f = { ...complete(), made: ['emergent-no-efforts'], shelterCompleted: 'yes' as const };
    expect(reasonAsked(f.made, ctx.asking)).toBe(true);
    expect(missingFields(f, ctx).map((m) => [m.label, m.tab])).toEqual([
      ['Reason for not making reasonable efforts', 'removal'],
      ['Completed by', 'shelter'],
    ]);
    expect(missingFields({ ...f, reasonNotMade: 'imminent-danger', shelterCompletedBy: 'manual' }, ctx)).toEqual(
      [],
    );
  });

  it('Select Disability asks every item, and the start of each Yes', () => {
    const f = { ...complete(), diagnosed: 'select-disability', conditions: { adhd: 'yes' as const } };
    expect(missingFields(f, ctx).map((m) => m.label)).toEqual([
      'Answer every disability question',
      'Start or diagnosis date',
    ]);
  });

  it('asks why there is no unsafe decision only when a chosen child has none', () => {
    expect(missingFields(complete(), { ...ctx, needsNoUnsafeReason: true }).map((m) => m.id)).toEqual(['rf-nu']);
  });

  it('the body: efforts multi-select, the reason only when asked, the physical address only on No', () => {
    const f = {
      ...complete(),
      made: ['child-care'],
      reasonNotMade: 'imminent-danger',
      childAddressSameAsPrimary: 'yes' as const,
      physicalAddress: '9 SYN Road',
      factors: '  SYN factors  ',
    };
    const body = removalBody(f, ctx.asking) as Record<string, unknown>;
    expect(body['efforts']).toEqual({ factors: 'SYN factors', made: ['child-care'] });
    expect(body['removedFrom']).toMatchObject({ primaryAddressVerified: true, physicalAddress: '' });
    expect(body).not.toHaveProperty('legalCustody');
    expect(body['circumstanceAnswers']).toEqual({ neglect: 'applies', runaway: 'does-not-apply' });
    expect(body['shelterAuthorization']).toEqual({ completed: 'no' });
  });

  it('"none apply" resets every item to No, asking first only when one is Yes or Unknown', () => {
    const f = { ...complete(), conditions: { adhd: 'unknown' as const } };
    expect(resetNeedsConfirm(f)).toBe(true);
    resetToNo(f, ctx.conditionKeys);
    expect(f.conditions).toEqual({ adhd: 'no', autism: 'no' });
    expect(resetNeedsConfirm(f)).toBe(false);
    expect(disabilityBody(f)).toEqual({ diagnosed: 'none-apply', conditions: f.conditions, details: {} });
  });

  it('a removal recorded before B4: the coded factor as text, one effort, the old diagnosed answer', () => {
    expect(diagnosedAnswer('yes')).toBe('select-disability');
    expect(diagnosedAnswer('no')).toBe('');
    const r = {
      removedAt: '2026-10-01T10:00:00Z',
      manner: 'court-ordered',
      reasons: ['neglect'],
      caretakerStructure: null,
      circumstances: 'SYN narrative text',
      efforts: { factor: 'imminent-risk', reasonableEfforts: 'child-oriented-activity' },
      disability: { diagnosed: 'yes', conditions: { adhd: 'yes' }, details: {} },
      removedFrom: { primaryAddressVerified: true },
    } as unknown as RemovalView;
    const f = formFromRemoval(r, (k) => `label ${k}`);
    expect(f).toMatchObject({
      factors: 'label imminent-risk',
      made: ['child-oriented-activity'],
      diagnosed: 'select-disability',
      primaryAddressVerified: 'yes',
      answers: { neglect: 'applies' },
    });
  });
});
