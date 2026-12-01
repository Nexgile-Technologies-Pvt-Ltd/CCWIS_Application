import { describe, expect, it } from 'vitest';
import {
  livingArrangementLabel,
  permanencyPlanSummary,
  placementSettingLabel,
  type LabelOf,
} from './approval-summaries.js';

const TABLES: Record<string, Record<string, string>> = {
  'permanency-goal': {
    'guardianship-relative': 'Guardianship by a relative',
    'guardianship-non-relative': 'Guardianship by a non-relative',
  },
  'placement-setting': { 'foster-family-non-relative': 'Foster family home, non-relative' },
  'living-arrangement-type': { hospital: 'Hospital' },
};
const label: LabelOf = async (table, key) => TABLES[table]?.[key] ?? null;

describe('approval summaries in code-table labels', () => {
  it('names both permanency goals by their labels', async () => {
    expect(
      await permanencyPlanSummary(label, {
        primaryGoal: 'guardianship-relative',
        concurrentGoal: 'guardianship-non-relative',
      }),
    ).toBe('Guardianship by a relative (concurrent Guardianship by a non-relative)');
  });

  it('says none without a concurrent goal and keeps an unknown key', async () => {
    expect(await permanencyPlanSummary(label, { primaryGoal: 'retired-goal', concurrentGoal: null })).toBe(
      'retired-goal (concurrent none)',
    );
  });

  it('labels the placement setting and the living arrangement type', async () => {
    expect(await placementSettingLabel(label, 'foster-family-non-relative')).toBe(
      'Foster family home, non-relative',
    );
    expect(await livingArrangementLabel(label, 'hospital')).toBe('Hospital');
    expect(await livingArrangementLabel(label, 'other')).toBe('other');
  });
});
