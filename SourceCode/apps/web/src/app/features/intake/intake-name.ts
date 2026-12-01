/** The parts of a report the intake name reads. */
interface Named {
  readonly participants: readonly {
    readonly roles: readonly string[];
    readonly headOfHousehold?: boolean;
    readonly person: { givenName: string; familyName: string } | null;
  }[];
}

/**
 * CPS-031 / CPS-034 (client defects 2026-11): the intake's name, which the case opened from it
 * carries too: the head of household's name, else the first alleged victim's, else the first
 * person's on the report; '' while nobody is on the report.
 */
export function intakeName(r: Named | null | undefined): string {
  const people = r?.participants ?? [];
  const p =
    people.find((x) => x.headOfHousehold) ??
    people.find((x) => x.roles.includes('alleged-victim')) ??
    people[0];
  // Framework-free (unit tested in node): the same "given family" as personName in shared/labels.
  return p?.person ? `${p.person.givenName} ${p.person.familyName}` : '';
}
