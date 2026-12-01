import { ValidationError } from '@ccwis/contracts';
import { type FormResponse, validateResponse } from '@ccwis/engine-forms';
import { Body, Controller, Headers, Inject, Injectable, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { z } from 'zod';
import { assertVersion, parseIfMatch, parseBody } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { RequirePermission, USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { CurrentActor } from '../../platform/platform.api.js';
import {
  APPROVAL_QUEUE,
  type ApprovalQueue,
  DEFINITION_READER,
  type DefinitionReader,
} from '../../workflow/workflow.api.js';
import { reportWorkflowFor } from './report-config.js';
import { assertReportEditable } from './report-editable.js';
import { allegationsOf, loadReport, participantsOf, type ReportRow, saveReport } from './report.store.js';
import { applicable, asLists, derivedSources, sdmProblems, withDerived } from './report-sdm-rules.js';
import { ACTIVE_SEN_FACT, activeSenChildren, withSenFact } from './report-sen.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';

const RECORD_TYPE = 'intake.report';

/**
 * The SDM screening tool on a CPS report (increment 85; CJAMS "SDM" tab, prototype `intake-sdm`).
 * The instrument is the purpose's `screeningForm` (intake.report-workflow); its answers feed the
 * screening table through `cps-ir.sdm-item`. One response per report, replaced on each save while
 * the report is a draft. The mandatory yes/no answers also set the report's fatality, trafficking
 * and provider flags, so case lists and extracts read one value.
 */
@Injectable()
export class ReportSdmService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
  ) {}

  save(actor: ActorContext, id: string, answers: FormResponse, expected?: number) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadReport(tx, id);
      assertVersion(row.version, expected, 'report'); // Increment 132 (F4 phase 1)
      await assertReportEditable(tx, row, this.approvals, this.users);
      const config = await reportWorkflowFor(tx, this.defs, row.purpose);
      if (!config.screeningForm)
        throw new ValidationError(`A ${config.label.toLowerCase()} report has no screening tool.`);
      const { definition, version } = await this.defs.form(tx, config.screeningForm);
      const options = new Map<string, string[]>();
      for (const f of definition.sections.flatMap((s) => s.fields)) {
        if (f.codeTable && !options.has(f.codeTable))
          options.set(f.codeTable, await this.codes.keys(tx, f.codeTable));
      }
      // Only answers to questions that apply are kept (a hidden follow-up does not count); increment
      // 144: the derived criteria are recomputed from the answers (cps-ir.sdm-derived).
      const fields = definition.sections.flatMap((s) => s.fields);
      const sources = await derivedSources(tx, this.defs);
      // Increment 173: an Active SEN child on the intake ticks Substance Exposed Newborn (read-only).
      const sen = (await activeSenChildren(tx, this.persons, row)).length > 0;
      answers = applicable(fields, withDerived(withSenFact(applicable(fields, answers), sen), sources));
      const problems = validateResponse(definition, answers, (t) => options.get(t) ?? []);
      problems.push(...(await sdmProblems(tx, this.defs, answers, await participantsOf(tx, id))));
      const request = answers['workerRequest'];
      if (request && request !== 'agree' && !String(answers['workerRequestReason'] ?? '').trim())
        problems.push({
          field: 'workerRequestReason',
          code: 'REQUIRED',
          message: 'Give the reason for your request to the supervisor',
        });
      if (problems.length) throw new ValidationError('Check the highlighted answers.', problems);
      const responseId = await this.responses.save(tx, {
        formKey: definition.key,
        formVersion: version,
        subjectType: RECORD_TYPE,
        subjectId: id,
        answers,
      });
      const updated = await saveReport(tx, row, {
        sdmResponseId: responseId,
        childFatality: answers['childFatality'] === 'yes',
        traffickingConcern: answers['traffickingConcern'] === 'yes',
        providerInvolved: answers['providerInvolved'] === 'yes',
        // Increment 144: the immediate response criteria are on the tool's response time decision.
        ...(fields.some((f) => f.key === 'immediateCriteria')
          ? { immediateCriteria: immediateCriteriaOf(answers) }
          : {}),
      });
      await tx.audit({
        action: 'report.sdm-saved',
        entityType: RECORD_TYPE,
        entityId: id,
        after: { form: `${definition.key}@v${version}`, workerRequest: request ?? null },
      });
      return updated;
    });
  }

  /** The saved SDM answers, or null when the report has none. */
  async answers(tx: Tx, row: ReportRow): Promise<FormResponse | null> {
    if (!row.sdmResponseId) return null;
    const stored = await this.responses.get(tx, row.sdmResponseId);
    const { definition } = await this.defs.form(tx, stored.formKey);
    const fields = definition.sections.flatMap((s) => s.fields);
    // Increment 173: the derived criteria as of now (a SEN child added after the tool was saved ticks it).
    const sen = (await activeSenChildren(tx, this.persons, row)).length > 0;
    return asLists(
      fields,
      applicable(fields, withDerived(withSenFact(stored.answers, sen), await derivedSources(tx, this.defs))),
    );
  }

  /** The tool for the report view: its form, answers and the groups the allegations open. */
  async view(tx: Tx, row: ReportRow, screeningForm: string) {
    if (!screeningForm) return null;
    const types = [...new Set((await allegationsOf(tx, row.id)).map((a) => a.type))];
    const groups = new Set<string>();
    for (const type of types) {
      const r = await this.defs.decide(tx, 'cps-ir.sdm-groups', { type });
      for (const out of r.outputs) groups.add(String(out['group']));
    }
    return {
      formKey: screeningForm,
      answers: await this.answers(tx, row),
      openGroups: [...groups],
      subtypes: await this.subtypes(tx, row),
      // Increment 144: which answers tick which greyed criterion (the web ticks them as you answer).
      derived: await derivedSources(tx, this.defs),
      // Increment 173: facts from the record the derived criteria use (an Active SEN child).
      facts: (await activeSenChildren(tx, this.persons, row)).length > 0 ? { [ACTIVE_SEN_FACT]: true } : {},
    };
  }

  /**
   * Allegation sub-types (increment 86, PO Q74: CJAMS records the SDM item under each maltreatment
   * type): for each type, the items of the SDM groups it opens. Empty when the purpose has no SDM.
   */
  async subtypes(tx: Tx, row: ReportRow): Promise<Record<string, { key: string; label: string }[]>> {
    const config = await reportWorkflowFor(tx, this.defs, row.purpose);
    if (!config.screeningForm) return {};
    const { definition } = await this.defs.form(tx, config.screeningForm);
    const out: Record<string, { key: string; label: string }[]> = {};
    for (const type of await this.codes.keys(tx, 'maltreatment-type')) {
      const groups = new Set(
        (await this.defs.decide(tx, 'cps-ir.sdm-groups', { type })).outputs.map((o) => String(o['group'])),
      );
      out[type] = definition.sections
        .filter((s) => groups.has(s.key))
        .flatMap((s) =>
          s.fields.filter((f) => f.type === 'checkbox').map((f) => ({ key: f.key, label: f.label })),
        );
    }
    return out;
  }
}

/** The criteria chosen under "Immediate response required" (none when no immediate response). */
function immediateCriteriaOf(answers: FormResponse): string[] {
  const chosen = answers['immediateCriteria'];
  return answers['responseTimeDecision'] === 'immediate' && Array.isArray(chosen) ? [...chosen] : [];
}

const SdmBody = z.object({
  answers: z.record(z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(z.string())])),
});

/** Saving the SDM screening tool (increment 85). */
@Controller('intake/reports')
export class ReportSdmController {
  constructor(private readonly sdm: ReportSdmService) {}

  @Put(':id/sdm')
  @RequirePermission('intake.report.use', 'use')
  save(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentActor() actor: ActorContext,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.sdm.save(actor, id, parseBody(SdmBody, body).answers, parseIfMatch(ifMatch));
  }
}
