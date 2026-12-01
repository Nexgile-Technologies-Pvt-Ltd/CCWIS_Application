import type { PersonDemographics } from '../../person/person.api.js';
import type { AfcarsMapper, ElementError } from './afcars-types.js';

type Err = (element: string, kind: ElementError['kind'], message: string) => void;

export interface ParentFacts {
  /** Recorded legal parents ("parent of" the child), with their demographics. */
  readonly parents: readonly PersonDemographics[];
  /** Ends of parental rights recorded in Court, per parent. */
  readonly rights: readonly { parentPersonId: string; status: string; effectiveOn: string }[];
  /** Termination of parental rights petitions filed for the child, oldest first. */
  readonly petitions: readonly string[];
  /** The child was abandoned: a circumstance at removal (1355.44(c)(1) "abandoned"). */
  readonly abandoned: boolean;
}

const year = (p: PersonDemographics | undefined) => p?.birthDate?.slice(0, 4) ?? null;

/**
 * AFCARS 1355.44(c) parent or legal guardian information (increment 37). Parents are the people
 * recorded as the child's parent; the first is a mother when one is recorded. Tribal membership is
 * "yes" when the parent has a recorded tribal affiliation and "unknown" otherwise, including
 * when no mother or father is recorded. The termination
 * or modification of each parent's rights comes from Court, mapped through `c.5` (relinquished is
 * voluntary, terminated is involuntary).
 */
export function parentElements(f: ParentFacts, map: AfcarsMapper, err: Err) {
  const parents = [...f.parents].sort((a, b) => (a.sex === 'f' ? -1 : b.sex === 'f' ? 1 : 0));
  const [first, second] = parents;
  if (!first && !f.abandoned) err('c.1', 'missing', 'No parent or legal guardian is recorded for the child.');
  else if (first && !year(first)) err('c.1', 'missing', "The first parent's year of birth is not recorded.");
  if (second && !year(second)) err('c.2', 'missing', "The second parent's year of birth is not recorded.");
  // Unknown is a valid answer: no recorded affiliation, or no mother or father recorded.
  const tribe = (sex: string) => (parents.find((x) => x.sex === sex)?.tribalAffiliation ? 'yes' : 'unknown');
  return {
    'c.1': first ? year(first) : f.abandoned ? 'abandoned' : null,
    'c.2': second ? year(second) : first ? 'not applicable' : f.abandoned ? 'abandoned' : null,
    'c.3': tribe('f'),
    'c.4': tribe('m'),
    'c.5': parents.map((p) => {
      const r = f.rights.find((x) => x.parentPersonId === p.id);
      if (!r) return { answer: 'Not applicable', petitionOn: null, on: null };
      const answer = map('c.5', r.status)?.value ?? null;
      if (!answer) err('c.5', 'invalid', `Parental rights status "${r.status}" has no federal mapping.`);
      const deceased = r.status === 'deceased-parent';
      return {
        answer,
        petitionOn: deceased ? 'Deceased' : (f.petitions[0] ?? null),
        on: deceased ? (p.deathDate ?? r.effectiveOn) : r.effectiveOn,
      };
    }),
  };
}
