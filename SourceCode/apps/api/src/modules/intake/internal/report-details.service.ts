import { assertVersion } from '../../../common/zod-body.js';
import { ValidationError } from '@ccwis/contracts';
import { type FormResponse, validateResponse } from '@ccwis/engine-forms';
import { Inject, Injectable } from '@nestjs/common';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import {
  APPROVAL_QUEUE,
  type ApprovalQueue,
  DEFINITION_READER,
  type DefinitionReader,
} from '../../workflow/workflow.api.js';
import { reportWorkflowFor } from './report-config.js';
import { loadReport, saveReport } from './report.store.js';
import { RECORD_TYPE } from './report.service.js';
import { assertReportEditable } from './report-editable.js';
import { detailsContext, withContextValues } from './report-roa.js';

/**
 * Details a purpose records on the report itself (information and referral: the request and what
 * was provided). The form is configured per purpose in intake.report-workflow; one response per
 * report, replaced on each save while the report is a draft.
 */
@Injectable()
export class ReportDetailsService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
  ) {}

  save(actor: ActorContext, id: string, answers: FormResponse, expectedVersion: number) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadReport(tx, id);
      assertVersion(row.version, expectedVersion, 'report'); // increment 142 (F4 phase 2)
      await assertReportEditable(tx, row, this.approvals, this.users);
      const config = await reportWorkflowFor(tx, this.defs, row.purpose);
      if (!config.detailsForm)
        throw new ValidationError(`A ${config.label.toLowerCase()} report has no details form.`);
      const { definition, version } = await this.defs.form(tx, config.detailsForm);
      const options = new Map<string, string[]>();
      for (const f of definition.sections.flatMap((s) => s.fields)) {
        if (f.codeTable && !options.has(f.codeTable))
          options.set(f.codeTable, await this.codes.keys(tx, f.codeTable));
      }
      // Increment 173: read-only prefilled answers (ROA State in state) are the server's.
      answers = withContextValues(definition, answers, await detailsContext(tx, this.defs, this.codes));
      const problems = validateResponse(definition, answers, (t) => options.get(t) ?? []);
      if (problems.length) throw new ValidationError('Check the highlighted answers.', problems);
      const responseId = await this.responses.save(tx, {
        formKey: definition.key,
        formVersion: version,
        subjectType: RECORD_TYPE,
        subjectId: id,
        answers,
      });
      const updated = await saveReport(tx, row, { detailsResponseId: responseId });
      await tx.audit({
        action: 'report.details-saved',
        entityType: RECORD_TYPE,
        entityId: id,
        after: { form: `${definition.key}@v${version}` },
      });
      return updated;
    });
  }
}
