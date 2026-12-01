import { Inject, Injectable } from '@nestjs/common';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { ageOn, PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import type { CaseworkCheck } from '../casework.api.js';
import { CourtLink } from './court-link.js';
import type { RemovalRow } from './removal.store.js';

const TABLE = 'casework.removal-start-checklist';
const CHECKS = ['legal-custody', 'birth-date', 'under-18', 'citizenship'] as const;

/**
 * Increment 176: the CJAMS Removal Start Date Checklist (FD 15 ¶118-119, img24): an active legal
 * custody record, the date of birth on or before the removal, not over 18, primary citizenship.
 * Which items block is `casework.removal-start-checklist`; the others are shown as advice.
 * Increment 242 (B4): the table also gives each item's wording and order (v3); the screen shows them.
 */
@Injectable()
export class RemovalStartChecklist {
  constructor(
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    private readonly court: CourtLink,
  ) {}

  async checks(tx: Tx, removal: RemovalRow): Promise<CaseworkCheck[]> {
    const [person] = await this.persons.demographics(tx, [removal.childPersonId]);
    const removedOn = new Intl.DateTimeFormat('en-CA', { timeZone: await this.calendar.timeZone(tx) }).format(
      removal.removedAt,
    );
    const custody = (await this.court.openCustodyOnCase(tx, removal.caseId)).some(
      (c) => c.childPersonId === removal.childPersonId,
    );
    const birth = person?.birthDate ?? null;
    const met: Record<(typeof CHECKS)[number], [boolean, string]> = {
      'legal-custody': [custody, custody ? 'Recorded in Court' : 'Record legal custody in Court'],
      'birth-date': [
        !!birth && birth <= removedOn,
        birth
          ? birth <= removedOn
            ? 'Recorded'
            : 'The date of birth is after the removal'
          : 'No date of birth',
      ],
      // Increment 184 (OOH-4): the age counts only once the date of birth is valid (on or before
      // the removal); a birth date after the removal never shows the age check as done.
      'under-18': [
        !!birth && birth <= removedOn && ageOn(birth, removedOn) < 18,
        !birth
          ? 'No date of birth'
          : birth > removedOn
            ? 'Correct the date of birth first: it is after the removal'
            : `Age ${ageOn(birth, removedOn)} at removal`,
      ],
      citizenship: [
        !!person?.citizenship,
        person?.citizenship ? 'Recorded' : "Record the child's primary citizenship in the person profile",
      ],
    };
    const out: { check: CaseworkCheck; order: number }[] = [];
    for (const check of CHECKS) {
      const row = (await this.defs.decide(tx, TABLE, { check })).outputs[0] ?? {};
      const [ok, detail] = met[check];
      out.push({
        check: {
          key: `start-${check}`,
          label: String(row['label'] || check),
          met: ok,
          detail,
          ...(row['blocking'] === false ? { advisory: true } : {}),
        },
        // An earlier table version has no order: keep the fixed order.
        order: Number(row['order'] ?? CHECKS.indexOf(check)),
      });
    }
    return out.sort((a, b) => a.order - b.order).map((x) => x.check);
  }
}
