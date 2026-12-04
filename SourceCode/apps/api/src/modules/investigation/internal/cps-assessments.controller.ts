import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import { z } from 'zod';
import { pdfFile } from '../../../common/assessment-pdf/pdf-file.js';
import { AssessmentReviewBody, FormAnswers } from '../../../common/form-answers.js';
import { parseBody, parseIfMatch } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { CpsAssessmentPdf } from './cps-assessment-pdf.js';
import { CpsAssessmentsService } from './cps-assessments.service.js';

const code = z.string().regex(/^[a-z][a-z0-9-]*$/);
/** Increment 201 (A-18): case documents attached from the form's documents checklist. */
const DocumentIds = z.array(z.string().uuid()).max(50).optional();
const AssessmentBody = z.object({
  type: code,
  childPersonId: z.string().uuid().optional(),
  answers: FormAnswers,
  /** Increment 147. */
  draft: z.boolean().optional(),
  supervisorId: z.string().uuid().optional(),
  documentIds: DocumentIds,
});
const ReviseBody = z.object({ answers: FormAnswers, documentIds: DocumentIds });
const SendBody = z.object({ supervisorId: z.string().uuid().optional() });
/**
 * Assessments on the CPS case (CPS-IR stage 5; increment 147 adds drafts, changes, deleting a draft,
 * sending again after a return, routing to a supervisor and the supervisor's review on the record).
 */
@Controller('investigation/cases')
export class CpsAssessmentsController {
  constructor(
    private readonly service: CpsAssessmentsService,
    private readonly pdfs: CpsAssessmentPdf,
  ) {}

  /** Increment 223 (A-5): the assessment as a server-generated PDF (audited), for a reader of the case. */
  @Get(':id/assessments/:assessmentId/pdf')
  @Header('Cache-Control', 'no-store')
  @RequirePermission('investigation.case.read', 'read')
  async pdf(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('assessmentId', ParseUUIDPipe) assessmentId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return pdfFile(await this.pdfs.pdf(a, id, assessmentId, capabilitiesOf(p.permissions)));
  }

  @Post(':id/assessments')
  @RequirePermission('investigation.case.use', 'use')
  submit(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.service.submit(a, id, parseBody(AssessmentBody, b), capabilitiesOf(p.permissions));
  }

  @Put(':id/assessments/:assessmentId')
  @RequirePermission('investigation.case.use', 'use')
  revise(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('assessmentId', ParseUUIDPipe) assessmentId: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.service.revise(
      a,
      id,
      assessmentId,
      parseBody(ReviseBody, b),
      capabilitiesOf(p.permissions),
      parseIfMatch(ifMatch),
    );
  }

  @Post(':id/assessments/:assessmentId/submit')
  @RequirePermission('investigation.case.use', 'use')
  send(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('assessmentId', ParseUUIDPipe) assessmentId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const { supervisorId } = parseBody(SendBody, b ?? {});
    return this.service.send(a, id, assessmentId, supervisorId, capabilitiesOf(p.permissions));
  }

  @Delete(':id/assessments/:assessmentId')
  @RequirePermission('investigation.case.use', 'use')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('assessmentId', ParseUUIDPipe) assessmentId: string,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.service.remove(a, id, assessmentId, capabilitiesOf(p.permissions), parseIfMatch(ifMatch));
  }

  /** Increment 201 (A-8): copy to a new draft, pre-filled. */
  @Post(':id/assessments/:assessmentId/copy')
  @RequirePermission('investigation.case.use', 'use')
  copy(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('assessmentId', ParseUUIDPipe) assessmentId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.service.copy(a, id, assessmentId, capabilitiesOf(p.permissions));
  }

  @Post(':id/assessments/:assessmentId/review')
  @RequirePermission('investigation.case.approve', 'use')
  review(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('assessmentId', ParseUUIDPipe) assessmentId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const input = parseBody(AssessmentReviewBody, b);
    return this.service.reviewOnRecord(a, id, assessmentId, input, capabilitiesOf(p.permissions));
  }
}

/** The same bodies for the CCWIS Field mobile app's assessment commands (field-assessments.ts). */
export { AssessmentBody, ReviseBody, SendBody };
