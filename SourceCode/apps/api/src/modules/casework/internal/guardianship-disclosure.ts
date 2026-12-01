import { ValidationError } from '@ccwis/contracts';
import type { guardianship } from '@ccwis/db';
import type { FormResponse } from '@ccwis/engine-forms';
import { GAP_DISCLOSURE_DERIVED } from '@ccwis/model';
import { Inject, Injectable } from '@nestjs/common';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { ageOn, PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { hasGoalFamily } from './adoption-planning.js';
import { CourtLink } from './court-link.js';
import { guardianPlacement, monthsBetween } from './guardianship-placement.js';

type Row = typeof guardianship.$inferSelect;
export type DerivedKey = (typeof GAP_DISCLOSURE_DERIVED)[number];
const REQUIREMENTS = 'casework.guardianship-requirements';
const STRUCTURES = 'casework.gap-placement-structures';

/** One of the disclosure items the system answers (increment 270). */
export interface DerivedItem {
  readonly key: DerivedKey;
  readonly value: 'yes' | 'no';
  /** Where the answer comes from, in words. */
  readonly detail: string;
}

/** What a new disclosure checklist starts with: from the application (GAP2-8). */
export interface DisclosurePrefill {
  readonly disclosureOn: string;
  readonly planningMeetingOn: string | null;
  readonly successorGuardian: string | null;
}

/**
 * Increment 270 (GAP2-8, GAP2-9): the guardianship disclosure checklist's system part. Items 1-5
 * are answered from the records, every time the checklist is saved or sent (the worker cannot
 * change them): placed with the guardian for the agency's months while in care; the placement's
 * structure approved for guardianship assistance (`casework.gap-placement-structures`); under the
 * agency's age (and under it at the order of custody and guardianship, once there is one);
 * reunification and adoption not goals of the approved permanency plan. The disclosure date is the
 * day of the first save; the planning meeting and successor guardian start from the application.
 */
@Injectable()
export class GuardianshipDisclosure {
  constructor(
    private readonly court: CourtLink,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
  ) {}

  private async requirement(tx: Tx, key: string): Promise<number> {
    return Number(
      (await this.defs.decide(tx, REQUIREMENTS, { requirement: key })).outputs[0]?.['value'] ?? 0,
    );
  }

  async derived(tx: Tx, row: Row): Promise<DerivedItem[]> {
    const months = await this.requirement(tx, 'months-with-relative');
    const maxAge = await this.requirement(tx, 'max-age-at-order');
    const today = await this.calendar.today(tx);
    const gp = await guardianPlacement(tx, row);
    const current = gp && gp.inCare && !gp.endAt ? gp : null;
    const so = current ? monthsBetween(current.startAt, tx.now) : 0;
    const allowed = current
      ? Number(
          (await this.defs.decide(tx, STRUCTURES, { structure: current.structure, setting: current.setting }))
            .outputs[0]?.['allowed'] ?? 0,
        ) === 1
      : false;
    const structure = current?.structure
      ? ((await this.codes.labelOf(tx, 'placement-structure', current.structure)) ?? current.structure)
      : null;
    const [child] = await this.persons.summaries(tx, [row.childPersonId]);
    const birth = child?.birthDate ?? null;
    const order = (await this.court.ordersForChild(tx, row.caseId, row.childPersonId)).find(
      (o) => o.type === 'guardianship-granted',
    );
    const ageNow = birth ? ageOn(birth, today) : null;
    const ageAtOrder = birth && order ? ageOn(birth, order.orderedOn) : null;
    const reunification = await hasGoalFamily(tx, this.defs, row.caseId, row.childPersonId, 'reunification');
    const adoption = await hasGoalFamily(tx, this.defs, row.caseId, row.childPersonId, 'adoption');
    const yes = (met: boolean) => (met ? 'yes' : 'no');
    return [
      {
        key: 'committedSixMonths',
        value: yes(Boolean(current) && so >= months),
        detail: current
          ? `${so} months with the guardian's home (${months} needed)`
          : "The child is not in care with the guardian's home",
      },
      {
        key: 'providerApproved',
        value: yes(allowed),
        detail: current
          ? `${structure ?? 'Placement structure not recorded'}${allowed ? '' : ': not approved for guardianship assistance'}`
          : "No current placement with the guardian's home",
      },
      {
        key: 'under18',
        value: yes(ageNow !== null && ageNow < maxAge && (ageAtOrder === null || ageAtOrder < maxAge)),
        detail:
          ageNow === null
            ? 'No date of birth recorded'
            : ageAtOrder !== null
              ? `Age ${ageAtOrder} at the order of custody and guardianship`
              : `Age ${ageNow} today`,
      },
      {
        key: 'reunificationRuledOut',
        value: yes(!reunification),
        detail: reunification
          ? 'Reunification is a goal of the approved permanency plan'
          : 'Reunification is not a goal of the approved permanency plan',
      },
      {
        key: 'adoptionRuledOut',
        value: yes(!adoption),
        detail: adoption
          ? 'Adoption is a goal of the approved permanency plan'
          : 'Adoption is not a goal of the approved permanency plan',
      },
    ];
  }

  /** The answers of a new checklist: today, and the application's meeting date and successor. */
  async prefill(tx: Tx, row: Row): Promise<DisclosurePrefill> {
    const app = row.applicationResponseId
      ? (await this.responses.get(tx, row.applicationResponseId)).answers
      : {};
    const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null);
    const saved = row.disclosureResponseId
      ? text((await this.responses.get(tx, row.disclosureResponseId)).answers['disclosureOn'])
      : null;
    return {
      disclosureOn: saved ?? (await this.calendar.today(tx)),
      planningMeetingOn: text(app['planningMeetingOn']),
      successorGuardian: text(app['successorGuardian']),
    };
  }

  /** The worker's answers with the system's: items 1-5 and the disclosure date (first save). */
  async prepare(tx: Tx, row: Row, answers: FormResponse): Promise<FormResponse> {
    const derived = await this.derived(tx, row);
    const { disclosureOn } = await this.prefill(tx, row);
    return { ...answers, ...Object.fromEntries(derived.map((d) => [d.key, d.value])), disclosureOn };
  }

  /** Sending refuses a system item that is No, saying why (GAP2-9 "All checkmarks must be checked"). */
  async assertDerivedYes(tx: Tx, row: Row): Promise<void> {
    const no = (await this.derived(tx, row)).filter((d) => d.value !== 'yes');
    if (no.length)
      throw new ValidationError(
        'Every checklist item must be Yes before the supervisor approves it.',
        no.map((d) => ({ field: d.key, code: 'NOT_MET', message: d.detail })),
      );
  }
}
