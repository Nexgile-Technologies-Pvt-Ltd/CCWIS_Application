import { intakeComment } from '@ccwis/db';
import { Body, Controller, Injectable, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { RequirePermission, type UserDirectory } from '../../authz/authz.api.js';
import { CurrentActor } from '../../platform/platform.api.js';
import { RECORD_TYPE } from './report.service.js';
import { loadReport } from './report.store.js';

const CommentBody = z.object({ body: z.string().trim().min(2).max(4000) });

/** The comments on a report, newest first, with who wrote them (increment 126). */
export async function commentsOf(tx: Tx, users: UserDirectory, reportId: string) {
  const rows = await tx.db
    .select()
    .from(intakeComment)
    .where(and(eq(intakeComment.reportId, reportId), isNull(intakeComment.deletedAt)))
    .orderBy(desc(intakeComment.createdAt));
  const names = await users.names(tx, [...new Set(rows.map((r) => r.createdBy))]);
  return rows.map((r) => ({
    id: r.id,
    body: r.body,
    createdAt: r.createdAt.toISOString(),
    authorName: names[r.createdBy] ?? 'Unknown user',
  }));
}

/**
 * Increment 126 (CJAMS intake comments): intake staff and the supervisor add comments to an intake
 * at any stage; comments are kept as written (a later comment corrects an earlier one). Audited.
 */
@Injectable()
export class ReportCommentsService {
  constructor(private readonly uow: UnitOfWork) {}

  add(actor: ActorContext, reportId: string, body: unknown) {
    const input = parseBody(CommentBody, body);
    return this.uow.run(actor, async (tx) => {
      await loadReport(tx, reportId);
      const [row] = await tx.db
        .insert(intakeComment)
        .values({
          agencyId: actor.agencyId,
          reportId,
          body: input.body,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning({ id: intakeComment.id });
      await tx.audit({
        action: 'report.comment-added',
        entityType: RECORD_TYPE,
        entityId: reportId,
        after: { commentId: row!.id },
      });
      return { id: row!.id };
    });
  }
}

@Controller('intake/reports')
export class ReportCommentsController {
  constructor(private readonly comments: ReportCommentsService) {}

  @Post(':id/comments')
  @RequirePermission('intake.report.use', 'use')
  add(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentActor() a: ActorContext) {
    return this.comments.add(a, id, body);
  }
}
