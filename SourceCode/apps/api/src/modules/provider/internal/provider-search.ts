import { z } from 'zod';
import type { ProviderSearch } from '../provider.api.js';

const code = z.string().regex(/^[a-z][a-z0-9-]*$/);

/**
 * Increment 189 (OOH-28; MAP r236-251): a provider's CJAMS search attributes as the provider product
 * sends them. Lists are code values (provider-sector, placement-child-characteristic,
 * bundled-placement-service, sex). Increment 250 (B6) adds the agency office and the placement
 * structures (placement-structure codes) the provider offers.
 */
export const SearchAttributesBody = z
  .object({
    sector: z.enum(['public', 'private']).nullable().optional(),
    childCharacteristics: z.array(code).max(30).optional(),
    bundledServices: z.array(code).max(30).optional(),
    zip: z.string().trim().max(10).nullable().optional(),
    youngestAge: z.number().int().min(0).max(21).nullable().optional(),
    oldestAge: z.number().int().min(0).max(21).nullable().optional(),
    genders: z.array(code).max(5).optional(),
    agencyOffice: z.string().trim().max(100).nullable().optional(),
    placementStructures: z.array(code).max(20).optional(),
    /** Increment 237 (OOH-41): the vendor service types offered (service-log-service-type codes). */
    serviceTypes: z.array(code).max(30).optional(),
  })
  .strict();
export type SearchAttributes = z.infer<typeof SearchAttributesBody>;

export interface SearchCandidate {
  readonly name: string;
  readonly externalId: string;
  readonly type: string;
  readonly county: string | null;
  readonly attributes: SearchAttributes;
  /** The caregivers' names (a public provider is a family home searched by its people). */
  readonly people: readonly { givenName: string; familyName: string }[];
}

const has = (value: string, part: string | undefined) =>
  !part?.trim() || value.toLowerCase().includes(part.trim().toLowerCase());

/**
 * Whether a provider meets the CJAMS Search Provider criteria. Empty criteria match. A public
 * provider is searched by a caregiver's first and last name, a private one by the provider name.
 * The age band and gender match when the provider's accepted range or genders cover them; a
 * provider that sent no range or genders is not excluded by them.
 */
export function matchesSearch(p: SearchCandidate, c: ProviderSearch): boolean {
  const a = p.attributes;
  if (c.sector && a.sector !== c.sector) return false;
  if (c.firstName || c.lastName || c.middleName) {
    const person = p.people.some(
      (x) => has(x.givenName, c.firstName) && has(x.givenName, c.middleName) && has(x.familyName, c.lastName),
    );
    if (!person) return false;
  }
  if (!has(p.name, c.providerName)) return false;
  if (c.providerId && p.externalId.toLowerCase() !== c.providerId.trim().toLowerCase()) return false;
  if (c.structure && p.type !== c.structure) return false;
  if (c.placementStructure && !(a.placementStructures ?? []).includes(c.placementStructure)) return false;
  if (c.localDepartment && (p.county ?? '').toLowerCase() !== c.localDepartment.trim().toLowerCase())
    return false;
  // Increment 250 (B6 "Agency office"): the office the provider product sent, else the county.
  if (
    c.agencyOffice &&
    (a.agencyOffice ?? p.county ?? '').toLowerCase() !== c.agencyOffice.trim().toLowerCase()
  )
    return false;
  if (c.childCharacteristic && !(a.childCharacteristics ?? []).includes(c.childCharacteristic)) return false;
  if (c.bundledService && !(a.bundledServices ?? []).includes(c.bundledService)) return false;
  // Increment 237 (OOH-41 new service): a vendor offering the service type.
  if (c.serviceType && !(a.serviceTypes ?? []).includes(c.serviceType)) return false;
  if (c.zip && !(a.zip ?? '').startsWith(c.zip.trim())) return false;
  // The age band searched must overlap the ages the provider accepts.
  if (c.youngestAge !== undefined && a.oldestAge != null && c.youngestAge > a.oldestAge) return false;
  if (c.oldestAge !== undefined && a.youngestAge != null && c.oldestAge < a.youngestAge) return false;
  if (c.gender && a.genders?.length && !a.genders.includes(c.gender)) return false;
  // Increment 250 (B6 "Choose Age"): one age inside the range the provider accepts.
  if (c.age !== undefined && a.youngestAge != null && c.age < a.youngestAge) return false;
  if (c.age !== undefined && a.oldestAge != null && c.age > a.oldestAge) return false;
  return true;
}
