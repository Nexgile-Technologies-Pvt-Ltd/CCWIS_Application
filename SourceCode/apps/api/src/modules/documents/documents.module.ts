import { Module } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../infrastructure/app-config.js';
import { AuthzModule } from '../authz/authz.module.js';
import { ConfigModule } from '../config/config.module.js';
import { PlatformModule } from '../platform/platform.module.js';
import { WorkflowModule } from '../workflow/workflow.module.js';
import {
  DOCUMENT_BINDINGS,
  DOCUMENT_DIRECTORY,
  FIELD_DOCUMENTS,
  LEGAL_HOLDS,
  SUBJECT_ACCESS,
  SUBJECT_ACCESS_REGISTRY,
} from './documents.api.js';
import { DocumentBindings } from './internal/bindings.js';
import { DocumentAccess } from './internal/document-access.js';
import { DocumentAnnotations } from './internal/document-annotations.js';
import { DocumentMultipart } from './internal/document-multipart.js';
import { DocumentRetention } from './internal/document-retention.js';
import { DocumentVersionsController } from './internal/document-versions.controller.js';
import { IndexFieldService } from './internal/index-fields.js';
import { LegalHoldService } from './internal/legal-holds.js';
import { LegalHoldsController } from './internal/legal-holds.controller.js';
import { SubjectAccessService } from './internal/subject-access.js';
import { DocumentPipeline } from './internal/document-pipeline.js';
import { DocumentUploads } from './internal/document-uploads.js';
import { FieldDocumentsService } from './internal/field-documents.js';
import { DocumentsController } from './internal/documents.controller.js';
import { OBJECT_STORE, S3ObjectStore } from './internal/object-store.js';
import { ClamAvScanner, DevSkipScanner, DOCUMENT_SCANNER, NoScanner } from './internal/scanner.js';
import { SearchIndexModule } from '../search/search-index.module.js';
import { DocumentSearchIndexer } from './internal/document-search-indexer.js';

/** The scanner the configuration names; dev-skip only against a local object store (increment 68). */
export function scannerFor(c: AppConfig) {
  if (c.DOCUMENT_SCANNER === 'clamav') {
    if (!c.CLAMAV_HOST) throw new Error('DOCUMENT_SCANNER=clamav needs CLAMAV_HOST');
    return new ClamAvScanner(c.CLAMAV_HOST, c.CLAMAV_PORT);
  }
  if (c.DOCUMENT_SCANNER === 'dev-skip') {
    if (!c.S3_ENDPOINT || !/^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(c.S3_ENDPOINT))
      throw new Error('DOCUMENT_SCANNER=dev-skip is only allowed against a local object store');
    return new DevSkipScanner();
  }
  return new NoScanner();
}

/**
 * Module `documents`: upload by signed URL, category access, the pipeline that hashes and scans a
 * completed upload, and download only after a clean scan (engineering-standard §6.6; increment 68).
 * Increment 140: every list, upload request and download also applies the subject's read rule,
 * registered by the module that owns the record (`SUBJECT_ACCESS_REGISTRY`).
 * Increment 161: index fields per category, versions, legal holds and the retention purge job.
 */
@Module({
  imports: [SearchIndexModule, ConfigModule, WorkflowModule, PlatformModule, AuthzModule],
  controllers: [DocumentsController, DocumentVersionsController, LegalHoldsController],
  providers: [
    DocumentSearchIndexer,
    { provide: OBJECT_STORE, inject: [APP_CONFIG], useFactory: (c: AppConfig) => new S3ObjectStore(c) },
    { provide: DOCUMENT_SCANNER, inject: [APP_CONFIG], useFactory: scannerFor },
    DocumentPipeline,
    { provide: DOCUMENT_DIRECTORY, useExisting: DocumentPipeline },
    DocumentUploads,
    // CCWIS Field mobile app (technical documentation C7): uploads with the device's document id.
    { provide: FIELD_DOCUMENTS, useClass: FieldDocumentsService },
    DocumentAnnotations,
    DocumentMultipart,
    SubjectAccessService,
    { provide: SUBJECT_ACCESS_REGISTRY, useExisting: SubjectAccessService },
    { provide: SUBJECT_ACCESS, useExisting: SubjectAccessService },
    DocumentAccess,
    IndexFieldService,
    LegalHoldService,
    { provide: LEGAL_HOLDS, useExisting: LegalHoldService },
    DocumentBindings,
    { provide: DOCUMENT_BINDINGS, useExisting: DocumentBindings },
    DocumentRetention,
  ],
  exports: [
    DOCUMENT_DIRECTORY,
    SUBJECT_ACCESS_REGISTRY,
    SUBJECT_ACCESS,
    LEGAL_HOLDS,
    DOCUMENT_BINDINGS,
    FIELD_DOCUMENTS,
  ],
})
export class DocumentsModule {}
