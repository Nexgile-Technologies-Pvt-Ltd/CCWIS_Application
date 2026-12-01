import { Inject, Injectable } from '@nestjs/common';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { IcwaLink } from './icwa-link.js';
import { activeRemovals } from './removal.store.js';

const BADGES_TABLE = 'casework.case-badges';
const REQUIRED_IDS_TABLE = 'person.required-identifiers';

/**
 * Indicators on a service case (increment 25): the ICWA badge when any child of the case has
 * reason to know (Q16-3; shown when `casework.case-badges` says so), and the identifiers a child in
 * care is missing (Q10-2; which ones are required is `person.required-identifiers`).
 */
@Injectable()
export class CaseIndicators {
  constructor(
    private readonly icwa: IcwaLink,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
  ) {}

  async icwaBadge(tx: Tx, childIds: readonly string[], shown?: boolean): Promise<boolean> {
    if (!(shown ?? (await this.icwaBadgeShown(tx)))) return false;
    for (const id of childIds) if (await this.icwa.reasonToKnow(tx, id)) return true;
    return false;
  }

  /** Increment 181: whether the ICWA badge is shown at all (a list reads it once, not per case). */
  icwaBadgeShown(tx: Tx): Promise<boolean> {
    return this.badgeShown(tx, 'icwa');
  }

  /** Missing identifier types per child in care on the case. */
  async missingIdentifiers(tx: Tx, caseId: string): Promise<Record<string, string[]>> {
    const inCare = (await activeRemovals(tx, caseId))
      .filter((r) => r.status !== 'submitted')
      .map((r) => r.childPersonId);
    if (inCare.length === 0) return {};
    const out = (await this.defs.decide(tx, REQUIRED_IDS_TABLE, { context: 'child-in-care' })).outputs[0];
    const required = String(out?.['types'] ?? '')
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    if (required.length === 0) return {};
    const present = await this.persons.identifierTypes(tx, inCare);
    return Object.fromEntries(
      inCare.map((id) => [id, required.filter((t) => !(present.get(id) ?? []).includes(t))]),
    );
  }

  private async badgeShown(tx: Tx, badge: string): Promise<boolean> {
    return (await this.defs.decide(tx, BADGES_TABLE, { badge })).outputs[0]?.['shown'] === true;
  }
}
