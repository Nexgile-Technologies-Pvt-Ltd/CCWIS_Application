import { ValidationError } from '@ccwis/contracts';
import { allegationDetail, allegationFinding, investigation } from '@ccwis/db';
import { type FormResponse, validateResponse } from '@ccwis/engine-forms';
import { Body, Controller, Headers, Inject, Injectable, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { parseIfMatch, parseBody } from '../../../common/zod-body.js';
import type { ActorContext, Tx } from '../../../infrastructure/unit-of-work.js';
import { ROW_HISTORY, type RowHistory } from '../../audit/audit.api.js';
import {
  capabilitiesOf,
  RequirePermission,
  USER_DIRECTORY,
  type UserDirectory,
} from '../../authz/authz.api.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { INTAKE_READER, type IntakeReader, type ReportFacts } from '../../intake/intake.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { INVESTIGATION_RECORD } from '../investigation.api.js';
import { findingAudit } from './finding-audit.js';
import { InvestigationService } from './investigation.service.js';
import { assertFindingsAllowed, type InvestigationRow } from './investigation.store.js';

/** The investigation's explanation narratives (CJAMS findings tab; product default form). */
export const EXPLANATIONS_FORM = 'cps-ir.findings-explanations';

/**
 * Findings detail (increment 90; CJAMS "Investigation findings"): the elements a finding is tested
 * against — a form chosen by maltreatment type and finding (investigation.finding-form; an agency
 * loads its statute) — and the ten explanation narratives of the investigation. Audited.
 */
@Injectable()
export class FindingFormsService {
  constructor(
    private readonly cases: InvestigationService,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(INTAKE_READER) private readonly intake: IntakeReader,
    @Inject(ROW_HISTORY) private readonly history: RowHistory,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
  ) {}

  /**
   * Increment 153 (CJAMS findings grid and its pop-up, v1 @65m42s–66m02s): choosing a finding opens
   * the elements of that maltreatment type and finding ("NEGLECT INDICATED"); SAVE records the
   * finding and its elements together. A finding with no elements form is recorded alone.
   */
  record(
    actor: ActorContext,
    id: string,
    allegationId: string,
    input: { finding: string; answers?: FormResponse | undefined },
    caps: readonly string[],
    expected?: number,
  ) {
    const save = async (tx: Tx, row: InvestigationRow) => {
      await this.cases.upsertFinding(tx, row, { allegationId, finding: input.finding });
      const type =
        (await this.intake.facts(tx, row.reportId)).allegations.find((a) => a.id === allegationId)?.type ??
        '';
      const formKey = await this.formFor(tx, type, input.finding);
      const responseId = formKey ? await this.save(tx, formKey, input.answers ?? {}, id) : null;
      await tx.db
        .update(allegationFinding)
        .set({ elementsResponseId: responseId })
        .where(
          and(eq(allegationFinding.investigationId, id), eq(allegationFinding.allegationId, allegationId)),
        );
      if (formKey)
        await tx.audit({
          action: 'investigation.finding-elements-saved',
          entityType: INVESTIGATION_RECORD,
          entityId: row.id,
          after: { allegationId, form: formKey },
        });
    };
    return this.cases.work(actor, id, caps, save, expected);
  }

  /**
   * Increment 153 (CJAMS: each victim / maltreatment type / maltreator panel has its own explanations
   * and SAVE, v1 @65m30s, @67m30s): the allegation's explanation narratives.
   */
  allegationExplanations(
    actor: ActorContext,
    id: string,
    allegationId: string,
    answers: FormResponse,
    caps: readonly string[],
    expected?: number,
  ) {
    const save = async (tx: Tx, row: InvestigationRow) => {
      await assertFindingsAllowed(tx, this.defs, row);
      if (!(await this.intake.facts(tx, row.reportId)).allegations.some((a) => a.id === allegationId))
        throw new ValidationError('That allegation is not part of this case.');
      const responseId = await this.save(tx, EXPLANATIONS_FORM, answers, id);
      await tx.db
        .insert(allegationDetail)
        .values({
          agencyId: actor.agencyId,
          investigationId: id,
          allegationId,
          explanationsResponseId: responseId,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .onConflictDoUpdate({
          target: [allegationDetail.agencyId, allegationDetail.allegationId],
          set: { explanationsResponseId: responseId, updatedBy: actor.userId, updatedAt: tx.now },
        });
      await tx.audit({
        action: 'investigation.explanations-saved',
        entityType: INVESTIGATION_RECORD,
        entityId: row.id,
        after: { allegationId, form: EXPLANATIONS_FORM },
      });
    };
    return this.cases.work(actor, id, caps, save, expected);
  }

  /** Which elements form a finding uses ('' when none). */
  async formFor(tx: Tx, type: string, finding: string): Promise<string> {
    const out = (await this.defs.decide(tx, 'investigation.finding-form', { type, finding })).outputs[0];
    return String(out?.['form'] ?? '');
  }

  elements(
    actor: ActorContext,
    id: string,
    allegationId: string,
    answers: FormResponse,
    caps: readonly string[],
    expected?: number,
  ) {
    const save = async (tx: Tx, row: InvestigationRow) => {
      await assertFindingsAllowed(tx, this.defs, row);
      const allegation = (await this.intake.facts(tx, row.reportId)).allegations.find(
        (a) => a.id === allegationId,
      );
      if (!allegation) throw new ValidationError('That allegation is not part of this case.');
      const [found] = await tx.db
        .select()
        .from(allegationFinding)
        .where(
          and(eq(allegationFinding.investigationId, id), eq(allegationFinding.allegationId, allegationId)),
        );
      if (!found) throw new ValidationError('Record the finding first.');
      const formKey = await this.formFor(tx, allegation.type, found.finding);
      if (!formKey) throw new ValidationError('This finding has no elements to record.');
      const responseId = await this.save(tx, formKey, answers, id);
      await tx.db
        .update(allegationFinding)
        .set({ elementsResponseId: responseId, updatedBy: actor.userId, updatedAt: tx.now })
        .where(eq(allegationFinding.id, found.id));
      await tx.audit({
        action: 'investigation.finding-elements-saved',
        entityType: INVESTIGATION_RECORD,
        entityId: row.id,
        after: { allegationId, form: formKey },
      });
    };
    // Increment 132 (F4 phase 1): If-Match carries the case version (the finding moves it via work()).
    return this.cases.work(actor, id, caps, save, expected);
  }

  explanations(
    actor: ActorContext,
    id: string,
    answers: FormResponse,
    caps: readonly string[],
    expected?: number,
  ) {
    const save = async (tx: Tx, row: InvestigationRow) => {
      await assertFindingsAllowed(tx, this.defs, row);
      const responseId = await this.save(tx, EXPLANATIONS_FORM, answers, id);
      // The case version moves once, in work(); this only links the response.
      await tx.db
        .update(investigation)
        .set({ explanationsResponseId: responseId })
        .where(eq(investigation.id, id));
      await tx.audit({
        action: 'investigation.explanations-saved',
        entityType: INVESTIGATION_RECORD,
        entityId: row.id,
        after: { form: EXPLANATIONS_FORM },
      });
    };
    return this.cases.work(actor, id, caps, save, expected);
  }

  /** For the case view: each finding's elements form and answers, and the explanations. */
  async view(tx: Tx, row: InvestigationRow, facts: ReportFacts) {
    const found = await tx.db
      .select()
      .from(allegationFinding)
      .where(eq(allegationFinding.investigationId, row.id));
    const elements: Record<string, { formKey: string; answers: FormResponse | null }> = {};
    for (const f of found) {
      const type = facts.allegations.find((a) => a.id === f.allegationId)?.type ?? '';
      const formKey = await this.formFor(tx, type, f.finding);
      if (!formKey) continue;
      elements[f.allegationId] = {
        formKey,
        answers: f.elementsResponseId ? (await this.responses.get(tx, f.elementsResponseId)).answers : null,
      };
    }
    const explanations = {
      formKey: EXPLANATIONS_FORM,
      answers: row.explanationsResponseId
        ? (await this.responses.get(tx, row.explanationsResponseId)).answers
        : null,
    };
    // Increment 153: each allegation's own explanations and the panel's audit grid.
    const details = await tx.db
      .select({
        allegationId: allegationDetail.allegationId,
        responseId: allegationDetail.explanationsResponseId,
      })
      .from(allegationDetail)
      .where(eq(allegationDetail.investigationId, row.id));
    const byAllegation: Record<string, FormResponse> = {};
    for (const d of details)
      if (d.responseId) byAllegation[d.allegationId] = (await this.responses.get(tx, d.responseId)).answers;
    const deps = {
      history: this.history,
      users: this.users,
      codes: this.codes,
      responses: this.responses,
      defs: this.defs,
    };
    // Which elements form each finding of each allegation opens (the CJAMS pop-up; '' for none).
    const findingKeys = await this.codes.keys(tx, 'finding');
    const choices: Record<string, Record<string, string>> = {};
    for (const a of facts.allegations) {
      choices[a.id] = {};
      for (const f of findingKeys) choices[a.id]![f] = await this.formFor(tx, a.type, f);
    }
    const audit = await findingAudit(tx, deps, row.id);
    return { elements, explanations, byAllegation, audit, choices };
  }

  private async save(tx: Tx, formKey: string, answers: FormResponse, investigationId: string) {
    const { definition, version } = await this.defs.form(tx, formKey);
    const options = new Map<string, string[]>();
    for (const f of definition.sections.flatMap((s) => s.fields))
      if (f.codeTable && !options.has(f.codeTable))
        options.set(f.codeTable, await this.codes.keys(tx, f.codeTable));
    const problems = validateResponse(definition, answers, (t) => options.get(t) ?? []);
    if (problems.length) throw new ValidationError('Check the highlighted answers.', problems);
    return this.responses.save(tx, {
      formKey: definition.key,
      formVersion: version,
      subjectType: INVESTIGATION_RECORD,
      subjectId: investigationId,
      answers,
    });
  }
}

const AnswersBody = z.object({
  answers: z.record(z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(z.string())])),
});

const RecordBody = z.object({
  finding: z.string().min(1).max(100),
  answers: AnswersBody.shape.answers.optional(),
});

/** Finding elements and explanations on a CPS case (increment 90). */
@Controller('investigation/cases')
export class FindingFormsController {
  constructor(private readonly forms: FindingFormsService) {}

  @Put(':id/findings/:allegationId/elements')
  @RequirePermission('investigation.case.use', 'use')
  elements(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('allegationId', ParseUUIDPipe) allegationId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
    @Headers('if-match') ifMatch?: string,
  ) {
    const { answers } = parseBody(AnswersBody, b);
    const caps = capabilitiesOf(p.permissions);
    return this.forms.elements(a, id, allegationId, answers, caps, parseIfMatch(ifMatch));
  }

  /** Increment 153: the finding and its elements (the CJAMS finding pop-up's SAVE). */
  @Put(':id/findings/:allegationId')
  @RequirePermission('investigation.case.use', 'use')
  record(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('allegationId', ParseUUIDPipe) allegationId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
    @Headers('if-match') ifMatch?: string,
  ) {
    const input = parseBody(RecordBody, b);
    return this.forms.record(
      a,
      id,
      allegationId,
      input,
      capabilitiesOf(p.permissions),
      parseIfMatch(ifMatch),
    );
  }

  /** Increment 153: one allegation's explanations (the panel's SAVE). */
  @Put(':id/findings/:allegationId/explanations')
  @RequirePermission('investigation.case.use', 'use')
  allegationExplanations(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('allegationId', ParseUUIDPipe) allegationId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
    @Headers('if-match') ifMatch?: string,
  ) {
    const { answers } = parseBody(AnswersBody, b);
    const caps = capabilitiesOf(p.permissions);
    return this.forms.allegationExplanations(a, id, allegationId, answers, caps, parseIfMatch(ifMatch));
  }

  @Put(':id/explanations')
  @RequirePermission('investigation.case.use', 'use')
  explanations(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
    @Headers('if-match') ifMatch?: string,
  ) {
    const { answers } = parseBody(AnswersBody, b);
    return this.forms.explanations(a, id, answers, capabilitiesOf(p.permissions), parseIfMatch(ifMatch));
  }
}
