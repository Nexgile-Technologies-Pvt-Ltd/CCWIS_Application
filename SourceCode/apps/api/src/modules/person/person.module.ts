import { AuditModule } from '../audit/audit.module.js';
import { HealthMedicationController } from './internal/health-medication.controller.js';
import { HealthMedicationService } from './internal/health-medication.js';
import { Module } from '@nestjs/common';
import { DocumentsModule } from '../documents/documents.module.js';
import { PersonSubjectAccess } from './internal/person-subject-access.js';
import { PlatformModule } from '../platform/platform.module.js';
import { WorkflowModule } from '../workflow/workflow.module.js';
import { PersonController } from './internal/person.controller.js';
import { PersonProfileController } from './internal/profile.controller.js';
import { ProfileService } from './internal/profile.service.js';
import { ConfigModule } from '../config/config.module.js';
import { PersonService } from './internal/person.service.js';
import { PersonEligibilityService } from './internal/person-eligibility.js';
import {
  PERSON_DIRECTORY,
  PERSON_ELIGIBILITY,
  PERSON_MERGE_REGISTRY,
  PERSON_PREFILL,
  PERSON_EDUCATION,
  PERSON_RECORDS,
  PERSON_CARDS,
  PROGRAM_ASSIGNMENTS,
  QUICK_PERSON_LOG,
} from './person.api.js';
import { PersonCardsController, PersonCardsService } from './internal/person-cards.js';
import { PersonPhotoController, PersonPhotoService } from './internal/person-photo.js';
import { PersonPrefillService } from './internal/person-prefill.js';
import { EducationBestInterestService } from './internal/education-best-interest.js';
import { PersonMergeController } from './internal/person-merge.controller.js';
import { PersonMergeService } from './internal/person-merge.service.js';
import { PersonMergeViews } from './internal/person-merge-views.js';
import { PersonDetailsController, PersonDetailsService } from './internal/person-details.js';
import { ProgramAssignmentController, ProgramAssignmentService } from './internal/program-assignment.js';
import { PersonRecordsController, PersonRecordsService } from './internal/person-records.js';
import { FormsModule } from '../forms/forms.module.js';
import { AuthzModule } from '../authz/authz.module.js';
import { EducationSubjectAccess } from './internal/education-subject-access.js';
import { SchoolDirectoryController, SchoolDirectoryService } from './internal/school-directory.js';
import {
  ProfileRulesController,
  ProfileSaveController,
  ProfileSaveService,
} from './internal/profile-save.controller.js';
import { SearchIndexModule } from '../search/search-index.module.js';
import { PersonSearchIndexer } from './internal/person-search-indexer.js';
// Increment 240 (B14): current health records for the youth transition plan's automatic fields.
import { PERSON_COORDINATES, PERSON_HEALTH } from './person.api.js';
import { PersonCoordinatesService } from './internal/person-coordinates.js';
import { PersonHealthSummaryService } from './internal/person-health-summary.js';

/** Module `person`: master person index and relationships (ADR-0008). */
@Module({
  imports: [
    SearchIndexModule,
    AuditModule,
    WorkflowModule,
    ConfigModule,
    PlatformModule,
    FormsModule,
    DocumentsModule,
    AuthzModule,
  ],
  controllers: [
    PersonController,
    PersonProfileController,
    PersonDetailsController,
    ProgramAssignmentController,
    PersonRecordsController,
    ProfileSaveController,
    ProfileRulesController,
    SchoolDirectoryController,
    PersonMergeController,
    PersonCardsController,
    PersonPhotoController,
    // Video 10 validation (217): medication refill, change and audit log.
    HealthMedicationController,
  ],
  providers: [
    PersonSearchIndexer,
    ProfileSaveService,
    PersonSubjectAccess,
    EducationSubjectAccess,
    SchoolDirectoryService,
    PersonService,
    ProfileService,
    PersonDetailsService,
    ProgramAssignmentService,
    PersonRecordsService,
    PersonMergeService,
    PersonMergeViews,
    PersonPhotoService,
    { provide: PERSON_MERGE_REGISTRY, useExisting: PersonMergeService },
    { provide: PERSON_DIRECTORY, useExisting: PersonService },
    { provide: PROGRAM_ASSIGNMENTS, useExisting: ProgramAssignmentService },
    { provide: PERSON_RECORDS, useExisting: PersonRecordsService },
    PersonPrefillService,
    { provide: PERSON_PREFILL, useExisting: PersonPrefillService },
    // Increment 207: an approved best interest determination is recorded on the Education record.
    EducationBestInterestService,
    { provide: PERSON_EDUCATION, useExisting: EducationBestInterestService },
    PersonEligibilityService,
    { provide: PERSON_ELIGIBILITY, useExisting: PersonEligibilityService },
    PersonCardsService,
    { provide: PERSON_CARDS, useExisting: PersonCardsService },
    { provide: QUICK_PERSON_LOG, useExisting: PersonCardsService },
    PersonHealthSummaryService,
    { provide: PERSON_HEALTH, useExisting: PersonHealthSummaryService },
    PersonCoordinatesService,
    { provide: PERSON_COORDINATES, useExisting: PersonCoordinatesService },
    HealthMedicationService,
  ],
  exports: [
    PERSON_DIRECTORY,
    PROGRAM_ASSIGNMENTS,
    PERSON_RECORDS,
    PERSON_MERGE_REGISTRY,
    PERSON_ELIGIBILITY,
    PERSON_PREFILL,
    PERSON_EDUCATION,
    PERSON_CARDS,
    QUICK_PERSON_LOG,
    PERSON_HEALTH,
    PERSON_COORDINATES,
  ],
})
export class PersonModule {}
