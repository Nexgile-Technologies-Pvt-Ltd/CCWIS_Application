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
import { parseIfMatch, parseBody } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { CaseAssessmentPdf } from './case-assessment-pdf.js';
import { CaseAssessmentsService } from './case-assessments.js';

const Answers = FormAnswers;
/** Increment 201 (A-18): case documents attached from the form's documents checklist. */
const DocumentIds = z.array(z.string().uuid()).max(50).optional();
const AssessmentBody = z.object({
  template: z.string().trim().min(1).max(64),
  childPersonId: z.string().uuid().optional(),
  answers: Answers,
  /** Increment 124. */
  draft: z.boolean().optional(),
  supervisorId: z.string().uuid().optional(),
  documentIds: DocumentIds,
});
const ReviseBody = z.object({
  answers: Answers,
  childPersonId: z.string().uuid().optional(),
  documentIds: DocumentIds,
});
const SendBody = z.object({ supervisorId: z.string().uuid().optional() });

/**
 * Service case assessments (increment 96; drafts, revisions and sending, increment 124; increment
 * 201: delete a draft, copy, and the supervisor's review on the record, as on the CPS case).
 */
@Controller('casework')
export class CaseAssessmentsController {
  constructor(
    private readonly service: CaseAssessmentsService,
    private readonly pdfs: CaseAssessmentPdf,
  ) {}

  /** Increment 223 (A-5): the assessment as a server-generated PDF (audited), for a reader of the case. */
  @Get('assessments/:id/pdf')
  @Header('Cache-Control', 'no-store')
  @RequirePermission('casework.case.read', 'read')
  async pdf(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return pdfFile(await this.pdfs.pdf(a, id, capabilitiesOf(p.permissions)));
  }

  @Post('cases/:id/assessments')
  @RequirePermission('casework.case.use', 'use')
  submit(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.service.submit(a, id, parseBody(AssessmentBody, b), capabilitiesOf(p.permissions));
  }

  @Put('assessments/:id')
  @RequirePermission('casework.case.use', 'use')
  revise(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const input = parseBody(ReviseBody, b);
    return this.service.revise(a, id, input, capabilitiesOf(p.permissions), parseIfMatch(ifMatch));
  }

  @Post('assessments/:id/submit')
  @RequirePermission('casework.case.use', 'use')
  send(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.service.send(a, id, parseBody(SendBody, b ?? {}).supervisorId, capabilitiesOf(p.permissions));
  }

  /** Increment 201 (A-8): delete a draft. */
  @Delete('assessments/:id')
  @RequirePermission('casework.case.use', 'use')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.service.remove(a, id, capabilitiesOf(p.permissions), parseIfMatch(ifMatch));
  }

  /** Increment 201 (A-8): copy to a new draft, pre-filled. */
  @Post('assessments/:id/copy')
  @RequirePermission('casework.case.use', 'use')
  copy(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.service.copy(a, id, capabilitiesOf(p.permissions));
  }

  /** Increment 201 (A-10): the supervisor's review on the record. */
  @Post('assessments/:id/review')
  @RequirePermission('casework.case.approve', 'use')
  review(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.service.reviewOnRecord(
      a,
      id,
      parseBody(AssessmentReviewBody, b),
      capabilitiesOf(p.permissions),
    );
  }
}

/** The same bodies for the CCWIS Field mobile app's assessment commands (field-assessments.ts). */
export { AssessmentBody, ReviseBody, SendBody };
