import { icwaInquiry, icwaNotice, icwaNoticeRecipient, tribalAffiliation } from '@ccwis/db';
import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { asc, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { parseIfMatch, parseBody } from '../../../common/zod-body.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { IcwaAccess } from './icwa-access.js';
import { IcwaNotices } from './icwa-notices.service.js';
import { IcwaService } from './icwa.service.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const code = z.string().trim().min(1).max(64);
const InquiryBody = z.object({
  caseId: z.string().uuid().optional(),
  askedOn: isoDate,
  respondent: code,
  respondentName: z.string().trim().max(120).optional(),
  response: code,
  tribesNamed: z.array(code).max(10).optional(),
  note: z.string().trim().max(2000).optional(),
});
const AffiliationBody = z.object({
  tribe: code,
  status: code,
  source: z.string().trim().min(2).max(200),
  effectiveOn: isoDate,
  reason: z.string().trim().max(1000).optional(),
});
const DeterminationBody = z.object({
  applies: z.boolean(),
  tribe: code.optional(),
  basis: z.string().trim().min(5).max(2000),
  determinedOn: isoDate,
  retroactiveReview: z.boolean().optional(),
});
const NoticeBody = z.object({
  caseId: z.string().uuid(),
  hearingId: z.string().uuid().optional(),
  hearingOn: isoDate,
});
const SendBody = z.object({ sentOn: isoDate, method: code });
const RecipientBody = z.object({
  receivedOn: isoDate.optional(),
  response: code.optional(),
  respondedOn: isoDate.optional(),
});

/** ICWA for a child (increment 16), explicit commands (§6.8). */
@Controller('icwa')
export class IcwaController {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly icwa: IcwaService,
    private readonly notices: IcwaNotices,
    private readonly access: IcwaAccess,
  ) {}

  @Get('children/:id')
  @RequirePermission('icwa.record.read', 'read')
  view(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.uow.run(a, async (tx) => {
      await this.access.assertRead(tx, id, capabilitiesOf(p.permissions), p.permissions);
      const inquiries = await tx.db
        .select()
        .from(icwaInquiry)
        .where(eq(icwaInquiry.childPersonId, id))
        .orderBy(desc(icwaInquiry.askedOn));
      const affiliations = await tx.db
        .select()
        .from(tribalAffiliation)
        .where(eq(tribalAffiliation.childPersonId, id))
        .orderBy(desc(tribalAffiliation.effectiveOn), desc(tribalAffiliation.createdAt));
      const determinations = await this.icwa.determinations(tx, id);
      const notices = await tx.db
        .select()
        .from(icwaNotice)
        .where(eq(icwaNotice.childPersonId, id))
        .orderBy(desc(icwaNotice.hearingOn));
      const recipients = notices.length
        ? await tx.db
            .select()
            .from(icwaNoticeRecipient)
            .where(
              inArray(
                icwaNoticeRecipient.noticeId,
                notices.map((n) => n.id),
              ),
            )
            .orderBy(asc(icwaNoticeRecipient.kind))
        : [];
      const current = determinations[0] ?? null;
      return {
        childPersonId: id,
        reasonToKnow: await this.icwa.reasonToKnow(tx, id),
        inquiries: inquiries.map((r) => ({
          id: r.id,
          askedOn: r.askedOn,
          respondent: r.respondent,
          respondentName: r.respondentName,
          response: r.response,
          tribesNamed: r.tribesNamed,
          note: r.note,
        })),
        affiliations: affiliations.map((r) => ({
          id: r.id,
          tribe: r.tribe,
          status: r.status,
          source: r.source,
          effectiveOn: r.effectiveOn,
          endedOn: r.endedOn,
          reason: r.reason,
        })),
        determination: current
          ? {
              id: current.id,
              versionNo: current.versionNo,
              status: current.status,
              applies: current.applies,
              tribe: current.tribe,
              basis: current.basis,
              determinedOn: current.determinedOn,
              retroactiveReview: current.retroactiveReview,
              decisionNote: current.decisionNote,
              checks: ['provisional', 'returned'].includes(current.status)
                ? await this.icwa.checks(tx, current)
                : [],
            }
          : null,
        notices: notices.map((n) => ({
          id: n.id,
          caseId: n.caseId,
          hearingId: n.hearingId,
          hearingOn: n.hearingOn,
          status: n.status,
          sentOn: n.sentOn,
          method: n.method,
          recipients: recipients
            .filter((r) => r.noticeId === n.id)
            .map((r) => ({
              id: r.id,
              kind: r.kind,
              name: r.name,
              receivedOn: r.receivedOn,
              response: r.response,
              respondedOn: r.respondedOn,
              version: r.version, // Increment 132 (F4 phase 1): If-Match on PUT recipients/:id
            })),
        })),
      };
    });
  }

  @Post('children/:id/inquiries')
  @RequirePermission('icwa.record.use', 'use')
  inquiry(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentActor() a: ActorContext) {
    return this.icwa.inquiry(a, id, parseBody(InquiryBody, b));
  }

  @Post('children/:id/affiliations')
  @RequirePermission('icwa.record.use', 'use')
  affiliation(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentActor() a: ActorContext) {
    return this.icwa.affiliation(a, id, parseBody(AffiliationBody, b));
  }

  @Post('children/:id/determinations')
  @RequirePermission('icwa.record.use', 'use')
  determine(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentActor() a: ActorContext) {
    return this.icwa.determine(a, id, parseBody(DeterminationBody, b));
  }

  @Post('determinations/:id/transitions/submit')
  @RequirePermission('icwa.record.use', 'use')
  submit(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.icwa.submit(a, id, capabilitiesOf(p.permissions));
  }

  @Post('children/:id/notices')
  @RequirePermission('icwa.record.use', 'use')
  notice(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentActor() a: ActorContext) {
    return this.notices.notice(a, id, parseBody(NoticeBody, b));
  }

  @Post('notices/:id/send')
  @RequirePermission('icwa.record.use', 'use')
  send(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentActor() a: ActorContext) {
    return this.notices.send(a, id, parseBody(SendBody, b));
  }

  @Put('recipients/:id')
  @RequirePermission('icwa.record.use', 'use')
  recipient(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.notices.recipient(a, id, parseBody(RecipientBody, b), parseIfMatch(ifMatch));
  }
}
