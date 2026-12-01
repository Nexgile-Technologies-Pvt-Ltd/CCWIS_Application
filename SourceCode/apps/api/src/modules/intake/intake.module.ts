import { ReportWorkload } from './internal/report-workload.js';
import { IntakePersonMerge } from './internal/intake-person-merge.js';
import { AuditModule } from '../audit/audit.module.js';
import {
  ReportRestrictedController,
  ReportRestrictedService,
  restrictedReports,
} from './internal/report-restricted.js';
import { Module } from '@nestjs/common';
import { ReportApprovalUnits } from './internal/report-approval-units.js';
import { DocumentsModule } from '../documents/documents.module.js';
import { ReportSubjectAccess } from './internal/report-subject-access.js';
import { AuthzModule } from '../authz/authz.module.js';
import { ConfigModule } from '../config/config.module.js';
import { FormsModule } from '../forms/forms.module.js';
import { FORM_RESPONSES, type FormResponses } from '../forms/forms.api.js';
import { PersonModule } from '../person/person.module.js';
import { PlatformModule } from '../platform/platform.module.js';
import { WorkflowModule } from '../workflow/workflow.module.js';
import {
  INTAKE_READER,
  INVESTIGATION_PORT_BINDING,
  type IntakeReader,
  SERVICE_CASE_PORT_BINDING,
} from './intake.api.js';
import { ReportDecisionService } from './internal/report-decision.service.js';
import { ReportDetailsService } from './internal/report-details.service.js';
import { ReportHouseholdService } from './internal/report-household.js';
import { ReportSdmController, ReportSdmService } from './internal/report-sdm.js';
import { ReportExtrasController, ReportExtrasService } from './internal/report-extras.js';
import { ReportCommentsController, ReportCommentsService } from './internal/report-comments.js';
import {
  ReportRelationshipsController,
  ReportRelationshipsService,
} from './internal/report-relationships.js';
import { ReportOverrideController, ReportOverrideService } from './internal/report-override.js';
import { ReportController } from './internal/report.controller.js';
import { ReportService } from './internal/report.service.js';
import { ReportDraftDeleteService } from './internal/report-draft-delete.js';
import {
  laterReportsInvolving,
  relatedReports,
  reportFacts,
  reportsOfPerson,
  reportSummary,
} from './internal/report.store.js';
import { ReportViews } from './internal/report.views.js';
import { CpsIdSearch, CpsIdSearchController } from './internal/report-roa.js';
import { reportListFacts } from './internal/report-list-facts.js';
import { SearchIndexModule } from '../search/search-index.module.js';
import { ReportSearchIndexer } from './internal/report-search-indexer.js';
import { sdmScreenings } from './internal/report-sdm-read.js';

/** Demo validation video 3 (C-190): the summary reads the request's details answers. */
const reader = (responses: FormResponses): IntakeReader => ({
  facts: reportFacts,
  laterReportsInvolving,
  summary: (tx, reportId) => reportSummary(tx, reportId, responses),
  relatedReports,
  restricted: restrictedReports,
  reportsOfPerson,
  listFacts: reportListFacts,
  sdmScreenings,
});

/** Module `intake`: reports, participants, allegations, screening (CPS-IR stages 1–2). */
@Module({
  imports: [
    SearchIndexModule,
    AuditModule,
    WorkflowModule,
    PersonModule,
    PlatformModule,
    AuthzModule,
    ConfigModule,
    FormsModule,
    DocumentsModule,
  ],
  controllers: [
    ReportController,
    ReportSdmController,
    ReportExtrasController,
    ReportCommentsController,
    ReportOverrideController,
    ReportRelationshipsController,
    ReportRestrictedController,
    CpsIdSearchController,
  ],
  providers: [
    ReportSearchIndexer,
    IntakePersonMerge,
    ReportApprovalUnits,
    ReportWorkload,
    ReportSubjectAccess,
    ReportService,
    ReportDraftDeleteService,
    ReportDecisionService,
    ReportDetailsService,
    ReportHouseholdService,
    ReportSdmService,
    ReportExtrasService,
    ReportCommentsService,
    ReportRelationshipsService,
    ReportOverrideService,
    ReportRestrictedService,
    CpsIdSearch,
    ReportViews,
    { provide: INTAKE_READER, useFactory: reader, inject: [FORM_RESPONSES] },
    { provide: INVESTIGATION_PORT_BINDING, useExisting: ReportDecisionService },
    { provide: SERVICE_CASE_PORT_BINDING, useExisting: ReportDecisionService },
  ],
  exports: [INTAKE_READER, INVESTIGATION_PORT_BINDING, SERVICE_CASE_PORT_BINDING],
})
export class IntakeModule {}
