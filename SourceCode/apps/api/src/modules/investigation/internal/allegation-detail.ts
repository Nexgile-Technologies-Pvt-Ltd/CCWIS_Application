import { ConcurrencyConflictError, ValidationError } from '@ccwis/contracts';
import { allegationDetail } from '@ccwis/db';
import {
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  Injectable,
  Param,
  ParseUUIDPipe,
  Put,
} from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { assertVersion, parseIfMatch, parseBody } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { ROW_HISTORY, type RowHistory } from '../../audit/audit.api.js';
import {
  capabilitiesOf,
  RequirePermission,
  USER_DIRECTORY,
  type UserDirectory,
} from '../../authz/authz.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { INTAKE_READER, type IntakeReader } from '../../intake/intake.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import type { Permissions } from '../../documents/documents.api.js';
import { INVESTIGATION_RECORD } from '../investigation.api.js';
import { changeEntries, type HistoryField } from './change-history.js';
import { InvestigationService } from './investigation.service.js';
import { InvestigationSubjectAccess } from './investigation-subject-access.js';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const text = (max: number) => z.string().trim().max(max);
const DetailBody = z
  .object({
    notApplicable: z.boolean(),
    location: text(500).nullable(),
    otherJurisdiction: z.boolean(),
    incidentStart: date.nullable(),
    incidentEnd: date.nullable(),
    incidentTime: z
      .string()
      .regex(/^\d{2}:\d{2}$/)
      .nullable(),
    approximate: z.boolean(),
    injuryAreas: z.array(z.string().max(500)).max(100),
    maltreatmentCharacteristics: z.array(z.string().max(500)).max(200),
    injuryCharacteristics: z.array(z.string().max(500)).max(100),
    injuryComment: text(4000).nullable(),
    characteristicsComment: text(4000).nullable(),
    providerInvolved: z.boolean(),
    fatalityContributing: z.boolean(),
  })
  .partial()
  .strict();
type DetailInput = z.infer<typeof DetailBody>;

/** The investigation's detail for each allegation of the case's report, keyed by allegation id. */
export async function allegationDetailsOf(tx: Tx, investigationId: string) {
  const rows = await tx.db
    .select()
    .from(allegationDetail)
    .where(eq(allegationDetail.investigationId, investigationId));
  return Object.fromEntries(rows.map((r) => [r.allegationId, r]));
}

/** The CJAMS lists (increment 153): field, code table. */
const LISTS = [
  ['injuryAreas', 'injury-area'],
  ['maltreatmentCharacteristics', 'maltreatment-characteristic'],
  ['injuryCharacteristics', 'injury-characteristic'],
] as const;

/** How each column reads in the allegation HISTORY (labels as on the CJAMS form). */
const HISTORY_FIELDS: Record<string, HistoryField> = {
  not_applicable: { label: 'This maltreatment is not applicable' },
  location: { label: 'Incident Location' },
  other_jurisdiction: { label: 'Is another jurisdiction assisting ?' },
  incident_start: { label: 'Date of Incident (Start Date)' },
  incident_end: { label: 'Date of Incident (End Date)' },
  incident_time: { label: 'Time of Incident' },
  approximate: { label: 'Approximate Date' },
  injury_areas: { label: 'Area of Injuries', codeTable: 'injury-area' },
  maltreatment_characteristics: {
    label: 'Maltreatment Characteristics',
    codeTable: 'maltreatment-characteristic',
  },
  injury_characteristics: { label: 'Injury Characteristics', codeTable: 'injury-characteristic' },
  injury_comment: { label: 'Injury Characteristics Comments' },
  characteristics_comment: { label: 'Maltreatment Characteristics Comments' },
  provider_involved: { label: 'Provider Involved Maltreatment' },
  fatality_contributing: { label: 'Contributing factor in the fatality?' },
};

/**
 * The CJAMS "Maltreatment allegation" tab (increment 89): per allegation, the incident period and
 * time, location, injuries and characteristics, provider involvement, contribution to a fatality, or
 * that it does not apply. One record per allegation, replaced on each save while the case is open;
 * audited. Increment 153 (v1 @62m12s–64m00s): the three CJAMS lists (code keys), the injury
 * characteristics comments, the required Date of Incident, Time of Incident and Maltreatment
 * Characteristics Comments (unless the maltreatment is not applicable), and the HISTORY.
 */
@Injectable()
export class AllegationDetailService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly cases: InvestigationService,
    private readonly access: InvestigationSubjectAccess,
    @Inject(INTAKE_READER) private readonly intake: IntakeReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(ROW_HISTORY) private readonly history: RowHistory,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
  ) {}

  /**
   * Increment 132 (F4 phase 1): `expected` (If-Match) is the version of the allegation's detail
   * record; it is checked once the record exists (the first save creates it).
   */
  save(
    actor: ActorContext,
    id: string,
    allegationId: string,
    input: DetailInput,
    caps: readonly string[],
    expected?: number,
  ) {
    return this.cases.work(actor, id, caps, async (tx, row) => {
      const facts = await this.intake.facts(tx, row.reportId);
      if (!facts.allegations.some((a) => a.id === allegationId))
        throw new ValidationError('That allegation is not on this case.');
      if (input.incidentStart && input.incidentEnd && input.incidentEnd < input.incidentStart) {
        const message = 'The end date cannot be before the start date.';
        throw new ValidationError(message, [{ field: 'incidentEnd', code: 'BEFORE_START', message }]);
      }
      const [existing] = await tx.db
        .select()
        .from(allegationDetail)
        .where(
          and(eq(allegationDetail.investigationId, id), eq(allegationDetail.allegationId, allegationId)),
        );
      // Increment 142 (F4 phase 2): If-Match 0 when there was no detail yet.
      assertVersion(existing?.version ?? 0, expected, 'allegation');
      await this.check(tx, input, existing);
      if (existing) {
        const saved = await tx.db
          .update(allegationDetail)
          .set({ ...input, version: existing.version + 1, updatedBy: actor.userId, updatedAt: tx.now })
          .where(and(eq(allegationDetail.id, existing.id), eq(allegationDetail.version, existing.version)))
          .returning({ id: allegationDetail.id });
        if (!saved.length)
          throw new ConcurrencyConflictError('Someone else changed this allegation. Reload it.');
      } else
        await tx.db.insert(allegationDetail).values({
          ...input,
          agencyId: actor.agencyId,
          investigationId: id,
          allegationId,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        });
      await tx.audit({
        action: 'investigation.allegation-detail-saved',
        entityType: INVESTIGATION_RECORD,
        entityId: row.id,
        after: { allegationId, ...input },
      });
    });
  }

  /**
   * CJAMS validation (v1 @63m04s–63m10s: "Please enter valid Time of Incident", "Please enter valid
   * Maltreatment Characteristics Comments"): the starred fields, unless the maltreatment is not
   * applicable; list values must be current codes (a value saved before stays accepted).
   */
  private async check(
    tx: Tx,
    input: DetailInput,
    existing: { notApplicable: boolean; [k: string]: unknown } | undefined,
  ): Promise<void> {
    const merged = { ...existing, ...input } as Record<string, unknown>;
    if (!merged['notApplicable']) {
      const problems = (
        [
          ['incidentStart', 'Please enter valid Date of Incident'],
          ['incidentTime', 'Please enter valid Time of Incident'],
          ['characteristicsComment', 'Please enter valid Maltreatment Characteristics Comments'],
        ] as const
      )
        .filter(([field]) => !String(merged[field] ?? '').trim())
        .map(([field, message]) => ({ field, code: 'REQUIRED', message }));
      if (problems.length) throw new ValidationError('Complete the required fields.', problems);
    }
    await assertCodes(
      tx,
      this.codes,
      LISTS.map(([field, table]) => {
        const before = new Set((existing?.[field] as string[] | undefined) ?? []);
        return { field, table, value: (input[field] ?? []).filter((v) => !before.has(v)) };
      }),
    );
  }

  /** CJAMS HISTORY on an allegation (v1 @64m00s): each saved change, newest first. */
  changes(actor: ActorContext, id: string, allegationId: string, permissions: Permissions) {
    return this.uow.run(actor, async (tx) => {
      await this.access.assertCanRead(tx, id, permissions);
      const [row] = await tx.db
        .select({ id: allegationDetail.id })
        .from(allegationDetail)
        .where(
          and(eq(allegationDetail.investigationId, id), eq(allegationDetail.allegationId, allegationId)),
        );
      if (!row) return [];
      const deps = { history: this.history, users: this.users, codes: this.codes };
      return changeEntries(tx, deps, 'investigation.allegation_detail', [row.id], HISTORY_FIELDS);
    });
  }
}

/** Allegation detail on a CPS case (increment 89). */
@Controller('investigation/cases')
export class AllegationDetailController {
  constructor(private readonly details: AllegationDetailService) {}

  @Put(':id/allegations/:allegationId/detail')
  @RequirePermission('investigation.case.use', 'use')
  save(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('allegationId', ParseUUIDPipe) allegationId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
    @Headers('if-match') ifMatch?: string,
  ) {
    const input = parseBody(DetailBody, b);
    const caps = capabilitiesOf(p.permissions);
    return this.details.save(a, id, allegationId, input, caps, parseIfMatch(ifMatch));
  }

  /** Increment 153: the allegation's HISTORY. */
  @Get(':id/allegations/:allegationId/history')
  @RequirePermission('investigation.case.read', 'read')
  history(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('allegationId', ParseUUIDPipe) allegationId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.details.changes(a, id, allegationId, p.permissions);
  }
}
