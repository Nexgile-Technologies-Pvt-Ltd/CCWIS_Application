import { evaluate } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import {
  ASSESSMENT_FOLLOW_UP_DUE,
  ASSESSMENT_FOLLOW_UP_TEMPLATE,
  ASSESSMENT_HEALTH_FOLLOW_UP,
} from './assessments-follow-up-tasks.js';
import { PRODUCT_DEFAULTS } from './index.js';

const codes = new Map(PRODUCT_DEFAULTS.codeTables.map((t) => [t.key, t.values.map((v) => v.key)]));
const followUps = [
  ...(codes.get('assessment-follow-up') ?? []),
  ...(codes.get('assessment-save-follow-up') ?? []),
].filter((k) => k !== 'none');
// The CPS case's and the service case's template lists.
const templates = [...(codes.get('assessment-type') ?? []), ...(codes.get('inhome-assessment-type') ?? [])];
const one = (r: ReturnType<typeof evaluate>) => r.outputs[0] ?? {};

describe('increment 205: follow-up due items (rules are data)', () => {
  it('ships the three tables in the product defaults', () => {
    const keys = PRODUCT_DEFAULTS.rules.map((r) => r.key);
    for (const t of [ASSESSMENT_FOLLOW_UP_TEMPLATE, ASSESSMENT_FOLLOW_UP_DUE, ASSESSMENT_HEALTH_FOLLOW_UP])
      expect(keys.filter((k) => k === t.key)).toHaveLength(1);
    expect(PRODUCT_DEFAULTS.release).toMatch(/^2026\.11-increment-\d+/); // a later release replaces it
  });

  it('maps every follow-up kind to a template the catalogue offers, a label and a done stage', () => {
    expect(followUps).toEqual(
      expect.arrayContaining([
        'in-home-safety-assessment',
        'placement-request',
        'out-of-home-safety-assessment',
        'home-health-reassessment',
        'transportation-plan-school-of-origin',
        'cans-ohp-reminder',
        'cans-f-reminder',
      ]),
    );
    for (const followUp of followUps) {
      const row = one(evaluate(ASSESSMENT_FOLLOW_UP_TEMPLATE, { followUp }));
      expect(templates, followUp).toContain(row['template']);
      expect(String(row['label']).length, followUp).toBeGreaterThan(3);
      expect(['saved', 'approved'], followUp).toContain(row['doneOn']);
    }
  });

  it('gives each follow-up kind sensible days and an owner, with a default row', () => {
    for (const followUp of [...followUps, 'an-agency-kind']) {
      const row = one(evaluate(ASSESSMENT_FOLLOW_UP_DUE, { followUp }));
      expect(Number(row['days']), followUp).toBeGreaterThan(0);
      expect(Number(row['days']), followUp).toBeLessThanOrEqual(60);
      expect(String(row['owner']).split('|')).toContain('primary');
      expect(String(row['owner']).split('|')).toContain('family');
    }
    expect(
      one(evaluate(ASSESSMENT_FOLLOW_UP_DUE, { followUp: 'out-of-home-safety-assessment' }))['days'],
    ).toBe(3);
    // Video 9, B-19: the transportation plan is in place within five school days (one calendar week).
    expect(
      one(evaluate(ASSESSMENT_FOLLOW_UP_DUE, { followUp: 'transportation-plan-school-of-origin' }))['days'],
    ).toBe(7);
  });

  it('a behavioural health entry reminds the CANS out-of-home or the CANS-F, by program area', () => {
    const health = (healthType: string, programArea: string) =>
      one(evaluate(ASSESSMENT_HEALTH_FOLLOW_UP, { healthType, programArea }))['followUp'];
    expect(health('behavioural-health', 'out-of-home')).toBe('cans-ohp-reminder');
    expect(health('behavioural-health', 'in-home-services')).toBe('cans-f-reminder');
    expect(health('behavioural-health', 'child-protection')).toBe('none');
    expect(health('medication', 'out-of-home')).toBe('none');
    expect(codes.get('health-record-type')).toContain('behavioural-health');
    expect(codes.get('program-area')).toEqual(expect.arrayContaining(['out-of-home', 'in-home-services']));
  });

  it('notifies the case worker when a follow-up is raised', () => {
    const subs = PRODUCT_DEFAULTS.rules.find((r) => r.key === 'notify.subscriptions');
    const row = subs?.rules.find((r) => r.id === 'assessment-follow-up');
    expect(row?.then['type']).toBe('assessment-follow-up');
    expect(codes.get('notification-type')).toContain('assessment-follow-up');
    const templatesTable = PRODUCT_DEFAULTS.rules.find((r) => r.key === 'notify.templates');
    expect(templatesTable?.rules.some((r) => r.id === 'assessment-follow-up')).toBe(true);
  });
});
