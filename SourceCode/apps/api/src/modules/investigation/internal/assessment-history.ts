import type { HistoryEntry } from '../../../infrastructure/history.js';
import { assessmentHistory as historyOf } from '../../workflow/workflow.api.js';

/**
 * Increment 147 (UPDATED DATE AND TIME / UPDATED BY / STATUS): an assessment's own events.
 * Increment 201: the shared lifecycle's history, as on the service case.
 */
export function assessmentHistory(
  history: readonly HistoryEntry[],
  assessmentId: string,
  names: Readonly<Record<string, string>>,
) {
  return historyOf(history, 'investigation.assessment-', assessmentId, names);
}
