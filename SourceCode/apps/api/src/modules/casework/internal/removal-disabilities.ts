import { Inject, Injectable } from '@nestjs/common';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { PERSON_DIRECTORY, type PersonDirectory, type PersonWellbeing } from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { assertCanRead, assertFamilyWorker, loadCase, members } from './casework.store.js';
import { NONE_APPLY } from './removal-form.js';
import { fieldError } from './removal.store.js';

type Answer = 'yes' | 'no' | 'unknown';

/** The disability band's answers (B4): the diagnosed answer and one answer per item. */
export interface DisabilityAnswers {
  /** Code table `disability-diagnosed` (select-disability, none-apply), or null when not answered. */
  readonly diagnosed: string | null;
  /** By `afcars-condition` key. */
  readonly conditions: Readonly<Record<string, Answer>>;
}

export interface DisabilitySaveInput extends DisabilityAnswers {
  /** Per item answered Yes: when it started and who diagnosed it (optional). */
  readonly details?: Readonly<
    Record<
      string,
      { startOn?: string | undefined; endOn?: string | undefined; evaluator?: string | undefined }
    >
  >;
}

/** The health record types the band reads and writes (the person's Disabilities/Special Needs). */
const CONDITION = 'condition';
const ASSESSMENT = 'assessment';

type Health = PersonWellbeing['health'][number];
/** Started by today and not ended: a record the band ends today (answered No) is no longer open. */
export const openOn = (h: Pick<Health, 'fromOn' | 'toOn'>, today: string) =>
  (!h.fromOn || h.fromOn <= today) && (!h.toOn || h.toOn > today);
const current = openOn;

/**
 * The answers the person's profile gives (GET HISTORY): an item with a current diagnosed condition
 * is Yes, an item with only ended ones is No; "Exam or assessment conducted and none of the
 * conditions apply" when an assessment is recorded and no condition is current.
 */
export function answersFromProfile(health: readonly Health[], today: string): DisabilityAnswers {
  const conditions: Record<string, Answer> = {};
  for (const h of health.filter((x) => x.type === CONDITION && x.afcarsCondition)) {
    const key = h.afcarsCondition!;
    if (current(h, today)) conditions[key] = 'yes';
    else conditions[key] ??= 'no';
  }
  const anyCurrent = Object.values(conditions).includes('yes');
  const assessed = health.some((h) => h.type === ASSESSMENT);
  return {
    diagnosed: anyCurrent ? 'select-disability' : assessed ? NONE_APPLY : null,
    conditions,
  };
}

/**
 * Increment 242 (B4, OOH-21): the removal form's Disability Details band, which has its own Save and
 * writes to the child's profile (Health: the Disabilities/Special Needs records that AFCARS
 * 1355.44(b)(9)-(b)(10) reads) through `person.api`:
 *
 * - an item answered Yes adds a diagnosed condition, unless one of that category is already current;
 * - an item answered No ends the current condition of that category (today), if there is one;
 * - Unknown changes nothing;
 * - "Exam or assessment conducted and none of the conditions apply" (every item No) also records the
 *   exam or assessment, today, unless one is already recorded today.
 *
 * GET HISTORY reads the same records back. Only the case's family worker saves, on an open case,
 * for a child of the case; the read follows the case read rule.
 */
@Injectable()
export class RemovalDisabilities {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
  ) {}

  history(actor: ActorContext, caseId: string, childPersonId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      await assertCanRead(tx, await loadCase(tx, caseId), actor, caps);
      await this.assertChild(tx, caseId, childPersonId);
      return this.read(tx, childPersonId);
    });
  }

  save(
    actor: ActorContext,
    caseId: string,
    childPersonId: string,
    input: DisabilitySaveInput,
    caps: readonly string[],
  ) {
    return this.uow.run(actor, async (tx) => {
      assertFamilyWorker(await loadCase(tx, caseId), actor.userId, caps);
      await this.assertChild(tx, caseId, childPersonId);
      await assertCodes(tx, this.codes, [
        { field: 'conditions', table: 'afcars-condition', value: Object.keys(input.conditions) },
        { field: 'diagnosed', table: 'disability-diagnosed', value: input.diagnosed },
      ]);
      const none = input.diagnosed === NONE_APPLY;
      if (none && Object.values(input.conditions).some((a) => a !== 'no'))
        throw fieldError(
          'conditions',
          'NONE_APPLY',
          'Every condition is No when the exam or assessment found none of them.',
        );
      const today = await this.calendar.today(tx);
      const [profile] = await this.persons.wellbeing(tx, [childPersonId]);
      const health = profile?.health ?? [];
      const labels = new Map((await this.codes.values(tx, 'afcars-condition')).map((v) => [v.key, v.label]));
      let added = 0;
      let ended = 0;
      for (const [condition, answer] of Object.entries(input.conditions)) {
        const open = health.filter(
          (h) => h.type === CONDITION && h.afcarsCondition === condition && current(h, today),
        );
        if (answer === 'yes' && !open.length) {
          const d = input.details?.[condition];
          if (d?.endOn && d.startOn && d.endOn < d.startOn)
            throw fieldError(`details.${condition}`, 'BEFORE_START', 'The end is before the start.');
          if (d?.startOn && d.startOn > today)
            throw fieldError(`details.${condition}`, 'IN_FUTURE', 'The start cannot be in the future.');
          await this.persons.addHealthEvent(tx, childPersonId, {
            type: CONDITION,
            description: labels.get(condition) ?? condition,
            provider: d?.evaluator?.trim() || null,
            fromOn: d?.startOn ?? today,
            toOn: d?.endOn ?? null,
            afcarsCondition: condition,
          });
          added++;
        }
        if (answer === 'no')
          for (const h of open)
            if (h.id) {
              await this.persons.endHealthEvent(tx, childPersonId, h.id, today);
              ended++;
            }
      }
      const assessedToday = health.some((h) => h.type === ASSESSMENT && h.fromOn === today);
      if (none && !assessedToday) {
        const said = (await this.codes.values(tx, 'disability-diagnosed')).find((v) => v.key === NONE_APPLY);
        await this.persons.addHealthEvent(tx, childPersonId, {
          type: ASSESSMENT,
          description: said?.label ?? NONE_APPLY,
          fromOn: today,
        });
        added++;
      }
      // The answers are sensitive: the audit names what was done, not the conditions.
      await tx.audit({
        action: 'casework.removal-disabilities-saved',
        entityType: SERVICE_CASE_RECORD,
        entityId: caseId,
        after: { childPersonId, added, ended },
      });
      return this.read(tx, childPersonId);
    });
  }

  private async read(tx: Tx, childPersonId: string): Promise<DisabilityAnswers> {
    const [profile] = await this.persons.wellbeing(tx, [childPersonId]);
    return answersFromProfile(profile?.health ?? [], await this.calendar.today(tx));
  }

  private async assertChild(tx: Tx, caseId: string, childPersonId: string): Promise<void> {
    const child = (await members(tx, caseId)).find((m) => m.personId === childPersonId);
    if (!child || !child.roles.includes('child'))
      throw fieldError('childPersonId', 'NOT_A_CHILD', 'Choose a child who is a member of this case.');
  }
}
