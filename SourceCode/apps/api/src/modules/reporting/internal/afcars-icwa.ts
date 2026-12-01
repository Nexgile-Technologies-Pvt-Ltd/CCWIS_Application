import type { IcwaAfcarsFacts } from '../../icwa/icwa.api.js';
import type { ElementError } from './afcars-types.js';

type Err = (element: string, kind: ElementError['kind'], message: string) => void;

/**
 * AFCARS 1355.44(b)(3)–(b)(6), for state title IV-E agencies (increment 35), from the ICWA module:
 * - (b)(3) inquiry made: yes when an inquiry is recorded.
 * - (b)(4) member or eligible: yes with a current member or eligible affiliation; unknown while there
 *   is reason to know or a claimed affiliation; no when inquiries found no reason to know.
 * - (b)(5) ICWA applies: the confirmed determination; otherwise unknown with reason to know, and no
 *   when inquiries found no reason to know. The date is the confirmed determination's date.
 * - (b)(6) legal notice sent to the tribe (25 U.S.C. 1912(a)), when ICWA applies.
 * Without any inquiry, (b)(4) and (b)(5) are missing rather than guessed (1355.43(d)).
 */
export function icwaElements(f: IcwaAfcarsFacts | undefined, err: Err) {
  const inquired = f?.inquired ?? false;
  const reasonToKnow = f?.reasonToKnow ?? false;
  const affiliations = f?.affiliations ?? [];
  const member = affiliations.some((a) => a.status === 'member' || a.status === 'eligible')
    ? 'yes'
    : reasonToKnow || affiliations.some((a) => a.status === 'claimed')
      ? 'unknown'
      : inquired
        ? 'no'
        : null;
  if (!member) err('b.4', 'missing', 'No ICWA inquiry is recorded, so tribal membership is not known.');
  const applies = f?.determination
    ? f.determination.applies
      ? 'yes'
      : 'no'
    : reasonToKnow
      ? 'unknown'
      : inquired
        ? 'no'
        : null;
  if (!applies) err('b.5', 'missing', 'No ICWA inquiry or determination is recorded.');
  return {
    'b.3': inquired ? 'yes' : 'no',
    'b.4': {
      member,
      tribes:
        member === 'yes'
          ? [...new Set([...affiliations.map((a) => a.tribe), ...(f?.tribesNamed ?? [])])]
          : [],
    },
    'b.5': { applies, notifiedOn: applies === 'yes' ? (f?.determination?.determinedOn ?? null) : null },
    'b.6': applies === 'yes' ? (f?.noticeSent ? 'yes' : 'no') : null,
  };
}
