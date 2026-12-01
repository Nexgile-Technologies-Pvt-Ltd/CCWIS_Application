import { ForbiddenError, NotFoundError } from '@ccwis/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { assessmentPdf } from '../../../common/assessment-pdf/assessment-pdf-source.js';
import { historyOf } from '../../../infrastructure/history.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { INTAKE_READER, type IntakeReader } from '../../intake/intake.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { INVESTIGATION_RECORD } from '../investigation.api.js';
import { assessmentHistory } from './assessment-history.js';
import {
  assertCanSee,
  assessments,
  canSeeRestricted,
  loadInvestigation,
  participants,
} from './investigation.store.js';

/**
 * Increment 223 (A-5): the PDF of an assessment on the CPS case, for a reader who may see the case
 * (the same gate as the case page: assigned, oversight in scope, the restricted and expunged rules).
 * The download is audited (`investigation.assessment-downloaded`).
 */
@Injectable()
export class CpsAssessmentPdf {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(INTAKE_READER) private readonly intake: IntakeReader,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
  ) {}

  pdf(actor: ActorContext, caseId: string, assessmentId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadInvestigation(tx, caseId);
      assertCanSee(row, actor, caps);
      if ((await this.intake.restricted(tx, [row.reportId])).size && !canSeeRestricted(row, actor, caps))
        throw new ForbiddenError('This case is restricted.');
      const a = (await assessments(tx, caseId)).find((x) => x.id === assessmentId);
      if (!a) throw new NotFoundError('Assessment not found');
      const history = await historyOf(tx, [caseId]);
      const names = await this.users.names(tx, [
        a.createdBy,
        a.decidedBy ?? '',
        a.routedTo ?? '',
        row.supervisorId,
        ...history.map((h) => h.actorId),
      ]);
      const people = await this.persons.summaries(
        tx,
        (await participants(tx, caseId)).map((p) => p.personId),
      );
      return assessmentPdf(
        tx,
        { defs: this.defs, codes: this.codes, responses: this.responses, calendar: this.calendar },
        {
          recordType: INVESTIGATION_RECORD,
          auditPrefix: 'investigation',
          caseId,
          caseLabel: 'Case number',
          caseNumber: row.caseNumber,
          assessmentId,
          template: a.type,
          templateTable: 'assessment-type',
          formResponseId: a.formResponseId,
          status: a.status,
          submittedAt: a.submittedAt?.toISOString() ?? null,
          decidedAt: a.decidedAt?.toISOString() ?? null,
          worker: names[a.createdBy] ?? null,
          supervisor: names[a.routedTo ?? row.supervisorId] ?? null,
          decidedBy: a.decidedBy ? (names[a.decidedBy] ?? null) : null,
          decisionNote: a.decisionNote,
          reviewedOn: a.reviewedOn,
          supervisorSignature: a.supervisorSignature,
          result: a.result,
          history: assessmentHistory(history, a.id, names),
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
