import { evaluate } from '@ccwis/engine-rules';
import { decisionField, liveDecision, scoreForm, subjectIds, validateResponse } from '@ccwis/engine-forms';
import { describe, expect, it } from 'vitest';
import {
  ASSESSMENT_CATALOGUE,
  MFIRA,
  MFIRA_FINAL,
  MFIRA_LEVEL,
  MFIRA_POINTS,
  SAFE_C,
  SAFE_C_OHP,
} from './assessments-cjams.js';

/** The answers the CPS-IR training video gives on the MFIRA index (v1 @52m30s–54m00s). */
export const MFIRA_VIDEO_ANSWERS = {
  currentReport: 'neglect',
  priorCps: 'yes',
  priorNeglect: 'three-plus',
  priorAbuse: 'none',
  priorCase: 'yes',
  childrenInvolved: 'zero-to-three',
  priorInjury: 'no',
  youngestAge: 'two-plus',
  childCharacteristics: ['none'],
  caregiverAssessment: ['none'],
  physicalCare: 'no',
  caregiverCharacteristics: ['none'],
  mentalHealth: 'no',
  substance: 'yes',
  substanceKinds: ['drugs'],
  drugsStatus: 'not-engaged',
  secondarySubstance: 'none',
  historyAsChild: 'yes',
  domesticViolence: 'no',
  housing: ['safe'],
  po1: 'no',
  po2: 'no',
  po3: 'no',
  po4: 'no',
  discretionary: 'no',
};

const scored = {
  ...MFIRA,
  scoring: { ...MFIRA.scoring!, resolved: { points: MFIRA_POINTS, level: MFIRA_LEVEL } },
};

describe('MFIRA index as the video shows it (increment 147)', () => {
  it('scores the demo answers Neglect 7, Abuse 3, High, item by item as the frames show', () => {
    const s = scoreForm(scored, MFIRA_VIDEO_ANSWERS)!;
    expect(s.totals).toEqual({ neglect: 7, abuse: 3 });
    expect(s.level).toBe('high');
    expect(s.items['priorCps']).toEqual({ neglect: 1, abuse: 0 });
    expect(s.items['priorNeglect']).toEqual({ neglect: 2, abuse: 0 });
    expect(s.items['priorCase']).toEqual({ neglect: 1, abuse: 1 });
    expect(s.items['substance']).toEqual({ neglect: 0, abuse: 1 });
    expect(s.items['historyAsChild']).toEqual({ neglect: 1, abuse: 1 });
    // Before the worker changed 2a to "Three or More" the frame shows Two = Neglect 1.
    expect(scoreForm(scored, { ...MFIRA_VIDEO_ANSWERS, priorNeglect: 'two' })!.items['priorNeglect']).toEqual(
      {
        neglect: 1,
        abuse: 0,
      },
    );
  });

  it('has 16 numbered items, item 12 split into alcohol and drugs with a treatment status each', () => {
    const index = MFIRA.sections.find((s) => s.key === 'index')!.fields;
    const numbered = index.filter((f) => /^\d+\. /.test(f.label)).map((f) => f.label.split('.')[0]);
    expect(numbered).toEqual(Array.from({ length: 16 }, (_, i) => String(i + 1)));
    const missing = validateResponse(MFIRA, {
      ...MFIRA_VIDEO_ANSWERS,
      substanceKinds: ['alcohol'],
      drugsStatus: undefined,
    });
    expect(missing.find((e) => e.field === 'alcoholStatus')?.message).toBe('Please Select values');
    expect(
      validateResponse(MFIRA, { substance: 'yes' }).find((e) => e.field === 'substanceKinds')?.message,
    ).toBe('Please Select at least one');
  });

  it('shows the final risk level live: scored, raised a level, or very high on a policy override', () => {
    const field = decisionField(scored)!;
    const live = { ...field, decision: { ...field.decision!, resolved: MFIRA_FINAL } };
    expect(liveDecision(scored, live, MFIRA_VIDEO_ANSWERS)).toBe('high');
    expect(liveDecision(scored, live, { ...MFIRA_VIDEO_ANSWERS, discretionary: 'yes' })).toBe('very-high');
    expect(liveDecision(scored, live, { ...MFIRA_VIDEO_ANSWERS, po2: 'yes' })).toBe('very-high');
    expect(evaluate(ASSESSMENT_CATALOGUE, { template: 'mfira' }).outputs[0]).toMatchObject({
      reviewedDate: true,
    });
    expect(evaluate(ASSESSMENT_CATALOGUE, { template: 'safe-c' }).outputs[0]).toMatchObject({
      reviewedDate: false,
    });
  });
});

describe('SAFE-C field fidelity (increment 147)', () => {
  it('covers several children, each a subject, and asks for a valid child', () => {
    const errors = validateResponse(SAFE_C, { children: [] }, () => []);
    expect(errors.find((e) => e.field === 'children')?.message).toBe('Please enter valid child info');
    expect(subjectIds(SAFE_C, { children: [{ child: 'a' }, { child: 'b' }] })).toEqual(['a', 'b']);
  });

  it('uses date-times, an optional capacity comment, and both time-frame boxes', () => {
    const all = SAFE_C.sections.flatMap((s) => s.fields);
    const type = (k: string) => all.find((f) => f.key === k)?.type;
    expect([type('initiatedOn'), type('lastSafetyPlanOn'), type('completedOn')]).toEqual([
      'datetime',
      'datetime',
      'datetime',
    ]);
    expect(all.find((f) => f.key === 'initiatedOn')?.prefill).toBe('now');
    expect(all.find((f) => f.key === 'pcChildComment')?.required).toBe(false);
    expect(all.find((f) => f.key === 'd1Comment')?.required).toBe(true);
    const timeframe = SAFE_C.sections.find((s) => s.key === 'timeframe')!.fields.map((f) => f.key);
    expect(timeframe).toEqual(expect.arrayContaining(['tfInitial', 'tfTrialVisit', 'tfReturnHome']));
    const ohp = SAFE_C_OHP.sections.find((s) => s.key === 'timeframe')!.fields.map((f) => f.key);
    expect(ohp).not.toContain('tfInitial');
    expect(all.find((f) => f.key === 'pcSelfControl')?.label).toContain('and/or wants');
  });
});
