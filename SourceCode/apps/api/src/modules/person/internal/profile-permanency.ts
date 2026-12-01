import type { person } from '@ccwis/db';
type PersonRow = typeof person.$inferSelect;

/** The prior-permanency answers of `DemographicsInput` (declared here: no import cycle). */
export interface PriorPermanencyInput {
  readonly priorAdoption?: string | null | undefined;
  readonly priorAdoptionOn?: string | null | undefined;
  readonly priorAdoptionIntercountry?: boolean | null | undefined;
  readonly priorGuardianship?: string | null | undefined;
  readonly priorGuardianshipOn?: string | null | undefined;
}

/**
 * Prior adoption and guardianship (AFCARS 1355.44(b)(15)–(b)(16)): kept when the request does not
 * send them; the date and intercountry answer only stand when the answer is yes.
 */
export function priorPermanency(input: PriorPermanencyInput, row: PersonRow) {
  const adoption = input.priorAdoption === undefined ? row.priorAdoption : input.priorAdoption;
  const guardianship =
    input.priorGuardianship === undefined ? row.priorGuardianship : input.priorGuardianship;
  const keep = <T>(sent: T | undefined, stored: T) => (sent === undefined ? stored : sent);
  return {
    priorAdoption: adoption,
    priorAdoptionOn: adoption === 'yes' ? keep(input.priorAdoptionOn, row.priorAdoptionOn) : null,
    priorAdoptionIntercountry:
      adoption === 'yes' ? keep(input.priorAdoptionIntercountry, row.priorAdoptionIntercountry) : null,
    priorGuardianship: guardianship,
    priorGuardianshipOn:
      guardianship === 'yes' ? keep(input.priorGuardianshipOn, row.priorGuardianshipOn) : null,
  };
}
