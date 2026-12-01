import { InvalidTransitionError, NotFoundError } from '@ccwis/contracts';
import { expertWitness, voluntaryConsent } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { desc, eq } from 'drizzle-orm';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { IcwaAccess } from './icwa-access.js';
import { audit, blank, childCase, courtSetting, notAfter, plusDays, saveRow } from './icwa-court-common.js';
import { fieldError } from './icwa.store.js';

export interface WitnessInput {
  readonly caseId: string;
  readonly fullName: string;
  readonly tribe?: string | undefined;
  readonly organization?: string | undefined;
  readonly contact?: string | undefined;
  readonly qualification: string;
  readonly diligentEfforts?: string | undefined;
  readonly proceeding: string;
  readonly hearingId?: string | undefined;
  readonly exceptionReason?: string | undefined;
  /** 25 CFR 23.122(c): the witness is not the caseworker regularly assigned to the child. */
  readonly notAssignedCaseworker: boolean;
}
export interface ConsentInput {
  readonly caseId: string;
  readonly consentingPersonId: string;
  readonly consentBy: string;
  readonly consentType: string;
  readonly consentOn: string;
  readonly judge: string;
  readonly court: string;
  readonly explainedIn: string;
  readonly interpreterLanguage?: string | undefined;
  readonly documentId?: string | undefined;
  readonly note?: string | undefined;
}

/**
 * Qualified expert witnesses and voluntary consent (increment 179; ICWA-18, ICWA-21).
 *
 * Witness (25 U.S.C. 1912(e)–(f); 25 CFR 23.121–23.122; Minn. Stat. 260.771 subd. 6): the agency
 * first seeks an expert designated by the child's tribe; any other qualification (subd. 6(d)) needs
 * the diligent efforts made; the caseworker assigned to the child may not serve. Each witness is for
 * a proceeding (placement, permanency, termination) and its hearing, with the testimony; an
 * exception (e.g. custody to a parent, subd. 6(a)) is recorded instead.
 *
 * Consent (25 U.S.C. 1913; 25 CFR 23.125–23.128): in writing before a judge who certifies it was
 * explained and understood (in English or interpreted), not before or within 10 days after the
 * child's birth. Consent to foster care may be withdrawn at any time and the child returned;
 * consent to termination or adoption may be withdrawn until the final decree.
 */
@Injectable()
export class IcwaWitnessConsent {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly access: IcwaAccess,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
  ) {}

  witnesses(tx: Tx, childId: string) {
    return tx.db
      .select()
      .from(expertWitness)
      .where(eq(expertWitness.childPersonId, childId))
      .orderBy(desc(expertWitness.createdAt));
  }

  consents(tx: Tx, childId: string) {
    return tx.db
      .select()
      .from(voluntaryConsent)
      .where(eq(voluntaryConsent.childPersonId, childId))
      .orderBy(desc(voluntaryConsent.consentOn));
  }

  addWitness(actor: ActorContext, childId: string, input: WitnessInput) {
    return this.uow.run(actor, async (tx) => {
      await childCase(tx, this.cases, childId, input.caseId);
      await assertCodes(tx, this.codes, [
        { field: 'qualification', table: 'qew-qualification', value: input.qualification },
        { field: 'proceeding', table: 'qew-proceeding', value: input.proceeding },
        { field: 'tribe', table: 'tribe', value: input.tribe ?? null },
      ]);
      if (!input.notAssignedCaseworker)
        throw fieldError(
          'notAssignedCaseworker',
          'REQUIRED',
          'The caseworker regularly assigned to the child may not serve as the expert (25 CFR 23.122(c)).',
        );
      if (input.qualification !== 'tribe-designated' && !blank(input.diligentEfforts))
        throw fieldError(
          'diligentEfforts',
          'REQUIRED',
          'Record the diligent efforts to find an expert designated by the tribe (Minn. Stat. 260.771 subd. 6(c)).',
        );
      const [row] = await tx.db
        .insert(expertWitness)
        .values({
          agencyId: actor.agencyId,
          childPersonId: childId,
          caseId: input.caseId,
          fullName: input.fullName.trim(),
          tribe: input.tribe ?? null,
          organization: blank(input.organization),
          contact: blank(input.contact),
          qualification: input.qualification,
          diligentEfforts: blank(input.diligentEfforts),
          proceeding: input.proceeding,
          hearingId: input.hearingId ?? null,
          exceptionReason: blank(input.exceptionReason),
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      await audit(tx, childId, 'icwa.expert-witness-added', {
        witnessId: row!.id,
        qualification: input.qualification,
        proceeding: input.proceeding,
      });
      return row;
    });
  }

  testimony(
    actor: ActorContext,
    id: string,
    input: { testimonyOn: string; summary: string; documentId?: string | undefined },
    expected?: number,
  ) {
    return this.uow.run(actor, async (tx) => {
      const [row] = await tx.db.select().from(expertWitness).where(eq(expertWitness.id, id));
      if (!row) throw new NotFoundError('Expert witness not found');
      assertVersion(row.version, expected, 'expert witness');
      await this.access.assertWritable(tx, row.childPersonId, row.caseId);
      if (row.exceptionReason)
        throw new InvalidTransitionError('No expert testimony is needed for this proceeding.');
      notAfter('testimonyOn', input.testimonyOn, await this.calendar.today(tx), 'testimony date');
      const saved = await saveRow(
        tx,
        expertWitness,
        row,
        {
          testimonyOn: input.testimonyOn,
          testimonySummary: input.summary.trim(),
          documentId: input.documentId ?? row.documentId,
        },
        'expert witness',
      );
      await audit(tx, row.childPersonId, 'icwa.expert-testimony', {
        witnessId: id,
        testimonyOn: input.testimonyOn,
      });
      return saved;
    });
  }

  recordConsent(actor: ActorContext, childId: string, input: ConsentInput) {
    return this.uow.run(actor, async (tx) => {
      const ctx = await childCase(tx, this.cases, childId, input.caseId);
      if (!ctx.members.some((m) => m.personId === input.consentingPersonId && m.personId !== childId))
        throw fieldError(
          'consentingPersonId',
          'NOT_A_MEMBER',
          'Choose the parent or custodian from the case.',
        );
      await assertCodes(tx, this.codes, [
        { field: 'consentBy', table: 'consent-by', value: input.consentBy },
        { field: 'consentType', table: 'consent-type', value: input.consentType },
        { field: 'explainedIn', table: 'consent-language', value: input.explainedIn },
      ]);
      notAfter('consentOn', input.consentOn, await this.calendar.today(tx), 'consent date');
      if (input.explainedIn === 'interpreted' && !blank(input.interpreterLanguage))
        throw fieldError('interpreterLanguage', 'REQUIRED', 'Record the language it was interpreted into.');
      const [child] = await this.persons.summaries(tx, [childId]);
      if (!child?.birthDate)
        throw fieldError('consentOn', 'NO_BIRTH_DATE', "Record the child's date of birth first.");
      const days = Number(await courtSetting(tx, this.defs, 'consent-after-birth-days')) || 10;
      if (input.consentOn <= plusDays(child.birthDate, days))
        throw fieldError(
          'consentOn',
          'TOO_EARLY',
          `Consent given before or within ${days} days after the child's birth is not valid (25 U.S.C. 1913(a)).`,
        );
      const [row] = await tx.db
        .insert(voluntaryConsent)
        .values({
          agencyId: actor.agencyId,
          childPersonId: childId,
          caseId: input.caseId,
          consentingPersonId: input.consentingPersonId,
          consentBy: input.consentBy,
          consentType: input.consentType,
          consentOn: input.consentOn,
          judge: input.judge.trim(),
          court: input.court.trim(),
          explainedIn: input.explainedIn,
          interpreterLanguage: input.explainedIn === 'interpreted' ? blank(input.interpreterLanguage) : null,
          documentId: input.documentId ?? null,
          status: 'executed',
          note: blank(input.note),
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      await audit(tx, childId, 'icwa.consent-recorded', {
        consentId: row!.id,
        consentType: input.consentType,
      });
      return row;
    });
  }

  /** The final decree of a termination or adoption, after which consent cannot be withdrawn. */
  decree(actor: ActorContext, id: string, finalDecreeOn: string, expected?: number) {
    return this.consent(actor, id, expected, async (tx, row) => {
      if (row.consentType === 'foster-care')
        throw new InvalidTransitionError('A consent to foster care has no final decree.');
      notAfter('finalDecreeOn', finalDecreeOn, await this.calendar.today(tx), 'decree date');
      if (finalDecreeOn < row.consentOn)
        throw fieldError('finalDecreeOn', 'BEFORE_CONSENT', 'The decree cannot be before the consent.');
      const saved = await saveRow(tx, voluntaryConsent, row, { finalDecreeOn }, 'consent');
      await audit(tx, row.childPersonId, 'icwa.consent-decree', { consentId: id, finalDecreeOn });
      return saved;
    });
  }

  withdraw(
    actor: ActorContext,
    id: string,
    input: { withdrawnOn: string; childReturnedOn?: string | undefined },
    expected?: number,
  ) {
    return this.consent(actor, id, expected, async (tx, row) => {
      const today = await this.calendar.today(tx);
      notAfter('withdrawnOn', input.withdrawnOn, today, 'withdrawal date');
      notAfter('childReturnedOn', input.childReturnedOn, today, 'return date');
      if (input.withdrawnOn < row.consentOn)
        throw fieldError('withdrawnOn', 'BEFORE_CONSENT', 'The withdrawal cannot be before the consent.');
      if (row.finalDecreeOn && input.withdrawnOn >= row.finalDecreeOn)
        throw new InvalidTransitionError(
          'After the final decree only the court can vacate it, for fraud or duress (25 U.S.C. 1913(d)).',
        );
      if (input.childReturnedOn && input.childReturnedOn < input.withdrawnOn)
        throw fieldError(
          'childReturnedOn',
          'BEFORE_WITHDRAWAL',
          'The child is returned after the withdrawal.',
        );
      const saved = await saveRow(
        tx,
        voluntaryConsent,
        row,
        {
          status: 'withdrawn',
          withdrawnOn: input.withdrawnOn,
          childReturnedOn: input.childReturnedOn ?? null,
        },
        'consent',
      );
      await audit(tx, row.childPersonId, 'icwa.consent-withdrawn', { consentId: id, ...input });
      return saved;
    });
  }

  private consent<T>(
    actor: ActorContext,
    id: string,
    expected: number | undefined,
    fn: (tx: Tx, row: typeof voluntaryConsent.$inferSelect) => Promise<T>,
  ) {
    return this.uow.run(actor, async (tx) => {
      const [row] = await tx.db.select().from(voluntaryConsent).where(eq(voluntaryConsent.id, id));
      if (!row) throw new NotFoundError('Consent not found');
      assertVersion(row.version, expected, 'consent');
      if (row.status === 'withdrawn') throw new InvalidTransitionError('This consent was withdrawn.');
      await this.access.assertWritable(tx, row.childPersonId, row.caseId);
      return fn(tx, row);
    });
  }
}
