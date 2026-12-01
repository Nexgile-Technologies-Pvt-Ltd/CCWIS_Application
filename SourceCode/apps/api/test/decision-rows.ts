/**
 * Video 1 f0070 and f0266 (CJAMS Submission History and DECISION grid): what the sender chose
 * (Status, Recommendation, comments), kept on the approval request of one kind on a report or case view.
 */
export const detailsOf = (body: { decisions: { kind: string; details?: unknown }[] }, kind: string) =>
  body.decisions.find((d) => d.kind === kind)?.details;
