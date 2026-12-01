import type { ProviderHousehold } from '../../provider/provider.api.js';
import { adoptiveParentElements } from './afcars-household.js';
import type { AfcarsMapper, ElementError } from './afcars-types.js';

type Err = (element: string, kind: ElementError['kind'], message: string) => void;

export interface PermanencyExitFacts {
  /** The adoption of the child, with the family facts recorded on it. */
  readonly adoption?:
    | { maritalStatus: string | null; relationship: readonly string[]; jurisdiction: string | null }
    | undefined;
  /** The finalised guardianship of the child, with the same family facts (increment 43). */
  readonly guardianship?:
    | { maritalStatus: string | null; relationship: readonly string[]; jurisdiction: string | null }
    | undefined;
  /**
   * Approved (or ended) subsidy agreements: program (guardianship | adoption) and agreement type
   * (increment 272, ADR-014).
   */
  readonly agreements: readonly { program: string; agreementType: string | null }[];
  /** Siblings, and siblings placed in the same home just before the exit. */
  readonly siblings: { total: number; together: number };
  /** The adoptive or guardian home's household and the exit date (Q38-1; increment 56). */
  readonly household?: ProviderHousehold | undefined;
  readonly exitOn?: string | undefined;
}

const RELATIONSHIPS = ['relative', 'kin', 'non-relative', 'foster-parent'];

/**
 * AFCARS 1355.44(h) for a child whose latest exit is to adoption or guardianship (increment 38):
 * (h)(1) marital status, (h)(2) relationship, (h)(13) jurisdiction (recorded on the adoption),
 * (h)(14) assistance agreement type (the subsidy agreement's type, mapped), (h)(15) siblings in the
 * home, and (h)(3)–(h)(12) the adoptive parents or guardians from the home's household (Q38-1).
 * A guardianship exit takes the facts from the finalised guardianship record (increment 43).
 */
export function permanencyExitElements(
  kind: 'adoption' | 'guardianship',
  f: PermanencyExitFacts,
  map: AfcarsMapper,
  err: Err,
) {
  const a = kind === 'adoption' ? f.adoption : f.guardianship;
  const coded = (element: string, code: string | null | undefined, what: string) => {
    if (!code) {
      err(element, 'missing', `${what} is not recorded for the ${kind}.`);
      return null;
    }
    const value = map(element, code)?.value ?? null;
    if (!value) err(element, 'invalid', `${what} "${code}" has no federal mapping.`);
    return value;
  };
  if (!a?.relationship.length)
    err('h.2', 'missing', `The child's relationship to the family is not recorded for the ${kind}.`);
  const agreement = f.agreements.find((x) => x.program === kind);
  return {
    'h.1': coded('h.1', a?.maritalStatus, 'The marital status of the family'),
    'h.2': a?.relationship.length
      ? Object.fromEntries(
          RELATIONSHIPS.map((r) => [
            map('h.2', r)?.value ?? r,
            a.relationship.includes(r) ? 'applies' : 'does not apply',
          ]),
        )
      : null,
    'h.3': f.exitOn ? adoptiveParentElements(f.household, f.exitOn, kind, map, err) : null,
    'h.13': coded('h.13', a?.jurisdiction, 'Where the family lives'),
    'h.14': agreement
      ? coded('h.14', agreement.agreementType, 'The type of the assistance agreement')
      : 'No agreement',
    'h.15': f.siblings.total ? f.siblings.together : 'not applicable',
  };
}
