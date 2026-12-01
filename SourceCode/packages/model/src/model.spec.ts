import { ACCESS_LEVELS } from '@ccwis/contracts';
import { describe, expect, it } from 'vitest';
import { CATALOGUE, ROLES, SCREENS, WORKFLOWS } from './index.js';

describe('generated model artefacts', () => {
  it('match the prototype catalogue counts (555 screens, 59 workflows, 21 roles)', () => {
    expect(CATALOGUE).toMatchObject({ screens: 555, workflows: 59, roles: 21 });
    expect(SCREENS).toHaveLength(CATALOGUE.screens);
    expect(WORKFLOWS).toHaveLength(CATALOGUE.workflows);
    expect(ROLES).toHaveLength(CATALOGUE.roles);
  });

  it('use unique ids', () => {
    for (const list of [SCREENS, WORKFLOWS, ROLES]) {
      expect(new Set(list.map((x) => x.id)).size).toBe(list.length);
    }
  });

  it('use only the four access levels', () => {
    const levels = new Set(ROLES.flatMap((r) => Object.values(r.access)));
    for (const level of levels) expect(ACCESS_LEVELS).toContain(level);
  });

  it('start the delivery sequence with CPS Investigative Response', () => {
    expect(WORKFLOWS[0]?.id).toBe('cps-ir');
    expect(WORKFLOWS[0]?.stages).toHaveLength(12);
  });
});
