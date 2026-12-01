import { NotFoundError } from '@ccwis/contracts';
import { placementPreference } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { desc, eq } from 'drizzle-orm';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { IcwaAccess } from './icwa-access.js';
import { audit, blank, childCase, notAfter, saveRow } from './icwa-court-common.js';
import { fieldError } from './icwa.store.js';

type Row = typeof placementPreference.$inferSelect;
const TABLE = 'icwa.placement-preferences';
const CATEGORIES: Record<string, string> = {
  temporary: 'icwa-preference-temporary',
  permanency: 'icwa-preference-permanency',
};

export interface PreferenceInput {
  readonly caseId: string;
  readonly placementId?: string | undefined;
  readonly placedOn: string;
  readonly proceeding: 'temporary' | 'permanency';
  readonly orderSource: 'state' | 'tribe';
  readonly tribeOrder?: readonly string[] | undefined;
  readonly category: string;
  readonly searchOn?: string | undefined;
  readonly searchNote?: string | undefined;
  readonly extendedFamilyConsidered?: boolean | undefined;
  readonly tribalHomeConsidered?: boolean | undefined;
  readonly preferenceConsidered?: boolean | undefined;
  /** A placement higher in the order was available and not used. */
  readonly higherAvailable?: boolean | undefined;
  readonly goodCause?: string | undefined;
  readonly goodCauseNote?: string | undefined;
  readonly courtFindingOn?: string | undefined;
}
export interface TribalInput {
  readonly tribalInput: string;
  readonly tribalInputOn: string;
  readonly note?: string | undefined;
}

/**
 * Placement preferences (increment 179; ICWA-17; M2 `mn-icwa-placement-preferences`; 25 U.S.C. 1915;
 * 25 CFR 23.129–23.132; Minn. Stat. 260.773). Each placement of an Indian child records the order
 * applied (the state's of subd. 3 or 4, or the tribe's own by resolution, subd. 2), the category
 * and its rank. Below the first preference the diligent search is documented (subd. 9). A placement
 * outside the order, or below an available higher one, is a deviation: it needs one of the four
 * grounds of good cause (subd. 10) and, once made, the court's finding date (subd. 13). The tribe's
 * input is recorded on it (concur, object, alternative).
 */
@Injectable()
export class IcwaPreferences {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly access: IcwaAccess,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
  ) {}

  list(tx: Tx, childId: string) {
    return tx.db
      .select()
      .from(placementPreference)
      .where(eq(placementPreference.childPersonId, childId))
      .orderBy(desc(placementPreference.placedOn), desc(placementPreference.createdAt));
  }

  record(actor: ActorContext, childId: string, input: PreferenceInput) {
    return this.uow.run(actor, async (tx) => {
      await childCase(tx, this.cases, childId, input.caseId);
      const table = CATEGORIES[input.proceeding]!;
      const tribeOrder = input.orderSource === 'tribe' ? [...new Set(input.tribeOrder ?? [])] : null;
      await assertCodes(tx, this.codes, [
        { field: 'category', table, value: input.category },
        ...(tribeOrder ?? []).map((value) => ({ field: 'tribeOrder', table, value })),
        { field: 'goodCause', table: 'preference-good-cause', value: input.goodCause ?? null },
      ]);
      if (tribeOrder && !tribeOrder.length)
        throw fieldError('tribeOrder', 'REQUIRED', "Record the tribe's order, first preference first.");
      const today = await this.calendar.today(tx);
      notAfter('placedOn', input.placedOn, today, 'placement date');
      notAfter('searchOn', input.searchOn, today, 'search date');
      notAfter('courtFindingOn', input.courtFindingOn, today, 'finding date');
      const rank = await this.rank(tx, input.proceeding, input.category, tribeOrder);
      // Subd. 9: the record shows the efforts to follow the order below the first preference.
      if (rank !== 1 && !input.searchOn)
        throw fieldError(
          'searchOn',
          'REQUIRED',
          'Record when the diligent search for a preferred placement was documented.',
        );
      const deviation = rank === null || input.higherAvailable === true;
      if (deviation && !input.goodCause)
        throw fieldError(
          'goodCause',
          'REQUIRED',
          'A placement outside the preference order needs a ground of good cause.',
        );
      const [row] = await tx.db
        .insert(placementPreference)
        .values({
          agencyId: actor.agencyId,
          childPersonId: childId,
          caseId: input.caseId,
          placementId: input.placementId ?? null,
          placedOn: input.placedOn,
          proceeding: input.proceeding,
          orderSource: input.orderSource,
          tribeOrder,
          category: input.category,
          rank,
          searchOn: input.searchOn ?? null,
          searchNote: blank(input.searchNote),
          extendedFamilyConsidered: input.extendedFamilyConsidered ?? false,
          tribalHomeConsidered: input.tribalHomeConsidered ?? false,
          preferenceConsidered: input.preferenceConsidered ?? false,
          deviation,
          goodCause: deviation ? (input.goodCause ?? null) : null,
          goodCauseNote: deviation ? blank(input.goodCauseNote) : null,
          courtFindingOn: deviation ? (input.courtFindingOn ?? null) : null,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      await audit(tx, childId, 'icwa.placement-preference-recorded', {
        preferenceId: row!.id,
        category: input.category,
        rank,
        deviation,
        rule: TABLE,
      });
      return row;
    });
  }

  /** The court's good-cause finding on a deviation (subd. 13), recorded later. */
  finding(actor: ActorContext, id: string, input: { courtFindingOn: string }, expected?: number) {
    return this.work(actor, id, async (tx, row) => {
      assertVersion(row.version, expected, 'placement preference');
      if (!row.deviation)
        throw fieldError('courtFindingOn', 'NO_DEVIATION', 'This placement follows the order.');
      notAfter('courtFindingOn', input.courtFindingOn, await this.calendar.today(tx), 'finding date');
      const saved = await saveRow(
        tx,
        placementPreference,
        row,
        { courtFindingOn: input.courtFindingOn },
        'placement preference',
      );
      await audit(tx, row.childPersonId, 'icwa.preference-finding', { preferenceId: id, ...input });
      return saved;
    });
  }

  tribalInput(actor: ActorContext, id: string, input: TribalInput, expected?: number) {
    return this.work(actor, id, async (tx, row) => {
      assertVersion(row.version, expected, 'placement preference');
      await assertCodes(tx, this.codes, [
        { field: 'tribalInput', table: 'tribal-placement-input', value: input.tribalInput },
      ]);
      notAfter('tribalInputOn', input.tribalInputOn, await this.calendar.today(tx), 'input date');
      const saved = await saveRow(
        tx,
        placementPreference,
        row,
        {
          tribalInput: input.tribalInput,
          tribalInputOn: input.tribalInputOn,
          tribalInputNote: blank(input.note),
        },
        'placement preference',
      );
      await audit(tx, row.childPersonId, 'icwa.preference-tribal-input', {
        preferenceId: id,
        input: input.tribalInput,
      });
      return saved;
    });
  }

  /** Rank in the tribe's order when it has one, otherwise `icwa.placement-preferences`; null outside it. */
  private async rank(tx: Tx, proceeding: string, category: string, tribeOrder: string[] | null) {
    if (category === 'none') return null;
    if (tribeOrder) {
      const at = tribeOrder.indexOf(category);
      return at < 0 ? null : at + 1;
    }
    const value = (await this.defs.decide(tx, TABLE, { proceeding, category })).outputs[0]?.['rank'];
    return typeof value === 'number' ? value : null;
  }

  private work<T>(actor: ActorContext, id: string, fn: (tx: Tx, row: Row) => Promise<T>) {
    return this.uow.run(actor, async (tx) => {
      const [row] = await tx.db.select().from(placementPreference).where(eq(placementPreference.id, id));
      if (!row) throw new NotFoundError('Placement preference not found');
      await this.access.assertWritable(tx, row.childPersonId, row.caseId);
      return fn(tx, row);
    });
  }
}
