/**
 * Demo validation of video 15 (OOH-34): the "goals-recorded" guard of the permanency plan, as a
 * pure rule over the goal table's rows. A plan needs a primary goal and a different concurrent
 * goal, and the child must be old enough for BOTH (the table's `minAge`, e.g. another planned
 * permanent living arrangement from 14). Before this the age applied to the primary goal only, so a
 * concurrent APPLA for a younger child passed.
 */
export interface GoalRule {
  readonly minAge: number;
}

export interface GoalsCheck {
  readonly met: boolean;
  /** The goal the child is too young for, with its minimum age; null when the ages are fine. */
  readonly tooYoung: { readonly goal: 'primary' | 'concurrent'; readonly minAge: number } | null;
}

export function goalsRecorded(
  plan: { readonly primaryGoal: string; readonly concurrentGoal: string | null },
  rules: { readonly primary: GoalRule; readonly concurrent: GoalRule | null },
  age: number | null,
): GoalsCheck {
  const young = (rule: GoalRule | null) =>
    rule !== null && rule.minAge > 0 && (age === null || age < rule.minAge);
  const tooYoung = young(rules.primary)
    ? { goal: 'primary' as const, minAge: rules.primary.minAge }
    : young(rules.concurrent)
      ? { goal: 'concurrent' as const, minAge: rules.concurrent!.minAge }
      : null;
  const met = Boolean(plan.concurrentGoal) && plan.concurrentGoal !== plan.primaryGoal && tooYoung === null;
  return { met, tooYoung };
}
