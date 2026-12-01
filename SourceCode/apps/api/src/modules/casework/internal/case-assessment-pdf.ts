import { NotFoundError } from '@ccwis/contracts';
import { caseAssessment } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { assessmentPdf } from '../../../common/assessment-pdf/assessment-pdf-source.js';
import { historyOf } from '../../../infrastructure/history.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { INTAKE_READER, type IntakeReader } from '../../intake/intake.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { assessmentHistory, DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { readableCase } from './case-read-gate.js';
import { ASSESSMENT_TEMPLATES } from './case-assessments.view.js';
import { members, SEALED_READ } from './casework.store.js';
import { InvestigationLink } from './investigation-link.js';

/**
 * Increment 223 (A-5): the PDF of an assessment on the service case, for a reader who may open the
 * case (the case page's own gate, `readableCase`: assigned, oversight in scope, sealed, restricted,
 * and the open investigation's worker). The download is audited (`casework.assessment-downloaded`).
 */
@Injectable()
export class CaseAssessmentPdf {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(INTAKE_READER) private readonly intake: IntakeReader,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    private readonly investigations: InvestigationLink,
  ) {}

  pdf(actor: ActorContext, assessmentId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const [a] = await tx.db
        .select()
        .from(caseAssessment)
        .where(and(eq(caseAssessment.id, assessmentId), isNull(caseAssessment.deletedAt)));
      if (!a) throw new NotFoundError('Assessment not found');
      const gate = { investigations: this.investigations, intake: this.intake };
      const row = await readableCase(tx, gate, actor, a.caseId, caps);
      const history = await historyOf(tx, [row.id]);
      const names = await this.users.names(tx, [
        a.createdBy,
        a.decidedBy ?? '',
        a.routedTo ?? '',
        row.supervisorId,
        ...history.map((h) => h.actorId),
      ]);
      const people = await this.persons.summaries(
        tx,
        (await members(tx, row.id, caps.includes(SEALED_READ))).map((m) => m.personId),
      );
      return assessmentPdf(
        tx,
        { defs: this.defs, codes: this.codes, responses: this.responses, calendar: this.calendar },
        {
          recordType: SERVICE_CASE_RECORD,
          auditPrefix: 'casework',
          caseId: row.id,
          caseLabel: 'Case number',
          caseNumber: row.caseNumber,
          assessmentId,
          template: a.template,
          templateTable: ASSESSMENT_TEMPLATES,
          formResponseId: a.formResponseId,
          status: a.status,
          // Before increment 124 an assessment was submitted when it was created.
          submittedAt: a.status === 'draft' ? null : (a.submittedAt ?? a.createdAt).toISOString(),
          decidedAt: a.decidedAt?.toISOString() ?? null,
          worker: names[a.createdBy] ?? null,
          supervisor: names[a.routedTo ?? row.supervisorId] ?? null,
          decidedBy: a.decidedBy ? (names[a.decidedBy] ?? null) : null,
          decisionNote: a.decisionNote,
          reviewedOn: a.reviewedOn,
          supervisorSignature: a.supervisorSignature,
          result: a.result,
          history: assessmentHistory(history, 'casework.assessment-', a.id, names),
          childPersonIds: a.childPersonIds.length
            ? a.childPersonIds
            : a.childPersonId
              ? [a.childPersonId]
              : [],
          people: new Map(people.map((p) => [p.id, `${p.givenName} ${p.familyName}`])),
        },
        caps,
      );
    });
  }
}
