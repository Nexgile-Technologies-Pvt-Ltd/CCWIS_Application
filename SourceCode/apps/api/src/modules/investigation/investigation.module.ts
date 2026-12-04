import { InvestigationWorkload } from './internal/investigation-workload.js';
import { InvestigationPersonMerge } from './internal/investigation-person-merge.js';
import { AuditModule } from '../audit/audit.module.js';
import { Module } from '@nestjs/common';
import { InvestigationApprovalUnits } from './internal/investigation-approval-units.js';
import { DocumentsModule } from '../documents/documents.module.js';
import { InvestigationSubjectAccess } from './internal/investigation-subject-access.js';
import { InvestigationRecordsController, InvestigationRecordsService } from './internal/case-records.js';
import { FindingNoticesController, FindingNoticesService } from './internal/finding-notices.js';
import { OverduePromptController, OverduePromptService } from './internal/overdue-prompt.js';
import { AuthzModule } from '../authz/authz.module.js';
import { CaseworkModule } from '../casework/casework.module.js';
import { ConfigModule } from '../config/config.module.js';
import { FormsModule } from '../forms/forms.module.js';
import { IntakeModule } from '../intake/intake.module.js';
import { PersonModule } from '../person/person.module.js';
import { PlatformModule } from '../platform/platform.module.js';
import { WorkflowModule } from '../workflow/workflow.module.js';
import { AppealService } from './internal/appeal.service.js';
import { CaseworkLinkService } from './internal/casework-link.service.js';
import { CaseItemsService } from './internal/case-items.service.js';
import { CpsAssessmentsController } from './internal/cps-assessments.controller.js';
import { CpsAssessmentPdf } from './internal/cps-assessment-pdf.js';
import { CpsAssessmentsService } from './internal/cps-assessments.service.js';
import { CpsAssessmentContext, CpsAssessmentContextController } from './internal/cps-assessment-context.js';
import { CompletionService } from './internal/completion.service.js';
import { ExpungementController } from './internal/expungement.controller.js';
import { ExpungementService } from './internal/expungement.service.js';
import { AllegationAppealController } from './internal/allegation-appeal.controller.js';
import { AllegationAppealService } from './internal/allegation-appeal.service.js';
import { InvestigationController } from './internal/investigation.controller.js';
import {
  InvestigationAssignment,
  InvestigationAssignmentController,
} from './internal/investigation-assignment.js';
import { InvestigationService } from './internal/investigation.service.js';
import { InvestigationTeam, InvestigationTeamController } from './internal/investigation-team.js';
import { InvestigationContactsService } from './internal/investigation-contacts.js';
import { InvestigationContactNotes } from './internal/investigation-contact-notes.js';
import { InvestigationContactNotesController } from './internal/investigation-contact-notes.controller.js';
import { InvestigationContactSubjectAccess } from './internal/investigation-contact-subject-access.js';
import { AllegationDetailController, AllegationDetailService } from './internal/allegation-detail.js';
import { CasePersonsController, CasePersonsService, CompletionChoices } from './internal/case-persons.js';
import { CasePersonCardsController, CasePersonCardsService } from './internal/case-person-cards.js';
import { FindingFormsController, FindingFormsService } from './internal/finding-forms.js';
import { InvestigationViews } from './internal/investigation.views.js';
import { SearchIndexModule } from '../search/search-index.module.js';
import { InvestigationSearchIndexer } from './internal/investigation-search-indexer.js';
import { CpsFieldAssessments } from './internal/field-assessments.js';
import { CpsFieldWork } from './internal/field-work.js';
import { INVESTIGATION_FIELD } from './investigation.api.js';

/** Module `investigation`: CPS investigation case, stages 3–12. Binds itself into intake's port. */
@Module({
  imports: [
    SearchIndexModule,
    AuditModule,
    WorkflowModule,
    IntakeModule,
    PersonModule,
    PlatformModule,
    AuthzModule,
    ConfigModule,
    FormsModule,
    CaseworkModule,
    DocumentsModule,
  ],
  // InvestigationAssignmentController first: its GET assignees must win over GET :id.
  controllers: [
    InvestigationRecordsController,
    FindingNoticesController,
    OverduePromptController,
    InvestigationAssignmentController,
    InvestigationTeamController,
    AllegationDetailController,
    CasePersonsController,
    CasePersonCardsController,
    FindingFormsController,
    InvestigationController,
    CpsAssessmentsController,
    CpsAssessmentContextController,
    InvestigationContactNotesController,
    ExpungementController,
    AllegationAppealController,
  ],
  providers: [
    InvestigationSearchIndexer,
    InvestigationPersonMerge,
    InvestigationApprovalUnits,
    InvestigationWorkload,
    InvestigationSubjectAccess,
    InvestigationContactSubjectAccess,
    InvestigationContactNotes,
    InvestigationRecordsService,
    FindingNoticesService,
    OverduePromptService,
    InvestigationService,
    InvestigationContactsService,
    AllegationDetailService,
    CasePersonsService,
    CasePersonCardsService,
    CompletionChoices,
    FindingFormsService,
    InvestigationAssignment,
    InvestigationTeam,
    CaseItemsService,
    CpsAssessmentsService,
    CpsAssessmentPdf,
    CpsAssessmentContext,
    CompletionService,
    AppealService,
    ExpungementService,
    AllegationAppealService,
    InvestigationViews,
    CaseworkLinkService,
    // CCWIS Field mobile app (technical documentation §6.3, C4, C16).
    CpsFieldAssessments,
    { provide: INVESTIGATION_FIELD, useClass: CpsFieldWork },
  ],
  exports: [INVESTIGATION_FIELD],
})
export class InvestigationModule {}
