/**
 * Video 1 f0014, f0089 (CJAMS toast after a person is saved: "Please establish relationships
 * between the alleged …"): true while an alleged victim and an alleged maltreator on the report have
 * no relationship recorded between them.
 */
export function relationshipMissing(report: {
  readonly participants: readonly { readonly personId: string; readonly roles: readonly string[] }[];
  readonly relationships?: readonly { readonly personAId: string; readonly personBId: string }[];
}): boolean {
  const withRole = (role: string) =>
    report.participants.filter((p) => p.roles.includes(role)).map((p) => p.personId);
  const related = (a: string, b: string) =>
    (report.relationships ?? []).some(
      (x) => (x.personAId === a && x.personBId === b) || (x.personAId === b && x.personBId === a),
    );
  const maltreators = withRole('alleged-maltreator');
  return withRole('alleged-victim').some((v) => maltreators.some((m) => m !== v && !related(v, m)));
}
