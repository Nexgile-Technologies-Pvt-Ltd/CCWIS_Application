import { PRODUCT_DEFAULTS } from '@ccwis/model';
import { describe, expect, it } from 'vitest';
import { CARRIED_ROLES, cardRoles } from './card-roles.js';

describe('video 10 (C-1.3): the service-case card roles', () => {
  it('adds the report’s initial contact caregiver role to the case roles, once', () => {
    expect(cardRoles(['parent'], ['alleged-maltreator', 'initial-contact-caregiver'])).toEqual([
      'parent',
      'initial-contact-caregiver',
    ]);
    expect(cardRoles(['parent', 'initial-contact-caregiver'], ['initial-contact-caregiver'])).toEqual([
      'parent',
      'initial-contact-caregiver',
    ]);
    expect(cardRoles(['child'])).toEqual(['child']);
  });

  it('every carried role is a case-member-role value, so the card labels it', () => {
    const table = PRODUCT_DEFAULTS.codeTables.find((t) => t.key === 'case-member-role');
    const keys = new Set(table?.values.map((v) => v.key));
    for (const r of CARRIED_ROLES) expect(keys.has(r), r).toBe(true);
  });
});
