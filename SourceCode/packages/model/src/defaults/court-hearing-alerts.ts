import type { DecisionTable } from '@ccwis/engine-rules';

/**
 * Increment 241 (OOH-11, OOH-12; spec part B §B2): the Court guidance as data.
 *
 * `court.hearing-alerts`: the banners of Hearing Details. A scheduled hearing within the window
 * whose petition is not yet filed with the court (no Court Petition ID: "To be confirmed") shows
 * the warning. The window (30 days) is the rule's range; an agency changes it as configuration.
 */
export const COURT_HEARING_ALERTS: DecisionTable = {
  key: 'court.hearing-alerts',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['daysUntilHearing', 'petitionFiled'],
  outputs: ['message', 'tone'],
  rules: [
    {
      id: 'hearing-soon-petition-not-filed',
      when: [{ between: [0, 30] }, { eq: false }],
      then: {
        message: 'You have an upcoming hearing within the next 30 days, and have not yet filed the petition',
        tone: 'warning',
      },
    },
  ],
};

/**
 * `court.petition-help`: the help text of Petition Details (OOH-11). Federal law requires court
 * oversight of a removed child; the timeframe after an emergency removal is state law, so the text
 * is configuration (the product default: within 24 hours or the next business day).
 */
export const COURT_PETITION_HELP: DecisionTable = {
  key: 'court.petition-help',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['topic'],
  outputs: ['text'],
  rules: [
    {
      id: 'emergency-removal',
      when: [{ eq: 'petition' }],
      then: {
        text: 'Removed children must have court oversight. After an emergency removal, the court hearing is within 24 hours or the next business day.',
      },
    },
  ],
};

export const COURT_241_RULES = [COURT_HEARING_ALERTS, COURT_PETITION_HELP] as const;
