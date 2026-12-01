/**
 * Increment 276 (GAP3-18, GAP3-19, GAP4-23): a service case's program text, from the program areas
 * the API lists for it (`casework.case-program-label`: the case's program and the open programs of
 * its people, e.g. "Guardianship assistance, Out of Home"); the case's own area when it lists none.
 */
export function caseProgramText(
  c: { readonly programArea: string; readonly programAreas?: readonly string[] },
  label: (key: string) => string,
): string {
  const areas = c.programAreas?.length ? c.programAreas : [c.programArea];
  return areas.map(label).filter(Boolean).join(', ');
}
