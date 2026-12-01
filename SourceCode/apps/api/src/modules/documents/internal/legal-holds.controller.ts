import {
  ConcurrencyConflictError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '@ccwis/contracts';
import { legalHold } from '@ccwis/db';
import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { assertVersion, parseBody, parseIfMatch } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { PERMISSIONS, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { DOCUMENT_EVENTS, DOCUMENT_PERMISSIONS } from '../documents.api.js';
import { DocumentAccess } from './document-access.js';
import { holdView, type HoldRow, LegalHoldService } from './legal-holds.js';
import { SubjectAccessService } from './subject-access.js';

const SUBJECT_TYPE = z.string().regex(/^[a-z][a-z0-9_.-]*$/);
const PlaceBody = z.union([
  z.object({ documentId: z.string().uuid(), reason: z.string().trim().min(1).max(1000) }),
  z.object({
    subjectType: SUBJECT_TYPE,
    subjectId: z.string().uuid(),
    reason: z.string().trim().min(1).max(1000),
  }),
]);
const ReleaseBody = z.object({ reason: z.string().trim().min(1).max(1000) });

/**
 * Increment 161: legal holds (model2.json `admin-sealing-legal-hold`, "Apply legal hold" on
 * `docs-document-detail`). A supervisor or administrator (`documents.legal-hold.use`) places a hold,
 * with a reason, on one document or on every document of a record (a case, a report, a person), and
 * releases it with a reason; both audited. Only on documents and records the user may read
 * (category and subject read rule, increment 140). While active, the documents it covers cannot be
 * deleted, superseded by a new version, re-indexed or purged by retention.
 */
@Controller('documents/legal-holds')
export class LegalHoldsController {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly access: DocumentAccess,
    private readonly subjects: SubjectAccessService,
    private readonly holds: LegalHoldService,
  ) {}

  /** The active holds on a record's documents (scope subject), for the documents panel. */
  @Get()
  @RequirePermission(PERMISSIONS.documentsDocumentRead, 'read')
  list(
    @Query('subjectType') subjectType: unknown,
    @Query('subjectId') subjectId: unknown,
    @CurrentActor() actor: ActorContext,
    @CurrentPrincipal() principal: Principal,
  ) {
    const type = parseBody(SUBJECT_TYPE, subjectType);
    const id = parseBody(z.string().uuid(), subjectId);
    return this.uow.run(actor, async (tx) => {
      await this.subjects.assertCanRead(tx, type, id, principal.permissions);
      const rows = await this.holds.activeOnSubject(tx, type, id);
      return rows.map((h) => holdView(h, principal.permissions));
    });
  }

  @Post()
  @RequirePermission(DOCUMENT_PERMISSIONS.legalHold, 'use')
  place(
    @Body() body: unknown,
    @CurrentActor() actor: ActorContext,
    @CurrentPrincipal() principal: Principal,
  ) {
    const input = parseBody(PlaceBody, body);
    return this.uow.run(actor, async (tx) => {
      let target: Pick<HoldRow, 'scope' | 'documentId' | 'subjectType' | 'subjectId'>;
      if ('documentId' in input) {
        await this.access.load(tx, input.documentId, principal, 'read');
        target = { scope: 'document', documentId: input.documentId, subjectType: null, subjectId: null };
      } else {
        await this.subjects.assertCanRead(tx, input.subjectType, input.subjectId, principal.permissions);
        target = {
          scope: 'subject',
          documentId: null,
          subjectType: input.subjectType,
          subjectId: input.subjectId,
        };
      }
      if (await this.duplicate(tx, target))
        throw new InvalidTransitionError('A legal hold is already in place on this.');
      const [row] = await tx.db
        .insert(legalHold)
        .values({
          agencyId: actor.agencyId,
          ...target,
          reason: input.reason,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      if (!row) throw new Error('Insert returned nothing');
      await tx.audit({
        action: 'document.legal-hold-placed',
        entityType: 'documents.legal-hold',
        entityId: row.id,
        after: { ...target, reason: input.reason },
      });
      await tx.publish({
        name: DOCUMENT_EVENTS.legalHoldPlaced,
        aggregateId: row.id,
        payload: { scope: row.scope },
      });
      return holdView(row, principal.permissions);
    });
  }

  /** Releases a hold (If-Match: the hold's version), with a reason. */
  @Post(':id/release')
  @RequirePermission(DOCUMENT_PERMISSIONS.legalHold, 'use')
  release(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() actor: ActorContext,
    @CurrentPrincipal() principal: Principal,
  ) {
    const expected = parseIfMatch(ifMatch);
    const { reason } = parseBody(ReleaseBody, body);
    return this.uow.run(actor, async (tx) => {
      const [row] = await tx.db.select().from(legalHold).where(eq(legalHold.id, id));
      if (!row) throw new NotFoundError('Legal hold not found');
      if (row.documentId) await this.access.load(tx, row.documentId, principal, 'read');
      else if (row.subjectType && row.subjectId)
        await this.subjects.assertCanRead(tx, row.subjectType, row.subjectId, principal.permissions);
      else throw new ValidationError('This hold names nothing.', []);
      assertVersion(row.version, expected, 'legal hold');
      if (row.releasedAt) throw new InvalidTransitionError('This legal hold has already been released.');
      const [released] = await tx.db
        .update(legalHold)
        .set({
          releasedAt: tx.now,
          releasedBy: actor.userId,
          releaseReason: reason,
          version: row.version + 1,
          updatedBy: actor.userId,
          updatedAt: tx.now,
        })
        .where(and(eq(legalHold.id, id), eq(legalHold.version, row.version)))
        .returning();
      if (!released) throw new ConcurrencyConflictError('Someone else changed this hold. Reload it.');
      await tx.audit({
        action: 'document.legal-hold-released',
        entityType: 'documents.legal-hold',
        entityId: id,
        before: { reason: row.reason },
        after: { releaseReason: reason },
      });
      await tx.publish({
        name: DOCUMENT_EVENTS.legalHoldReleased,
        aggregateId: id,
        payload: { scope: row.scope },
      });
      return { ...holdView(released, principal.permissions), releasedAt: tx.now.toISOString() };
    });
  }

  private async duplicate(
    tx: Tx,
    t: Pick<HoldRow, 'scope' | 'documentId' | 'subjectType' | 'subjectId'>,
  ): Promise<boolean> {
    if (t.scope === 'subject') return this.holds.subjectHeld(tx, t.subjectType!, t.subjectId!);
    const [found] = await tx.db
      .select({ id: legalHold.id })
      .from(legalHold)
      .where(and(isNull(legalHold.releasedAt), eq(legalHold.documentId, t.documentId!)));
    return Boolean(found);
  }
}
