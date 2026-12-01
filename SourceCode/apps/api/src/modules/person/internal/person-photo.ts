import { ConcurrencyConflictError, ForbiddenError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { person } from '@ccwis/db';
import {
  Body,
  Controller,
  Delete,
  Headers,
  HttpCode,
  Inject,
  Injectable,
  Param,
  ParseUUIDPipe,
  Put,
} from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { assertVersion, parseBody, parseIfMatch } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, documentCategoryPermission, RequirePermission } from '../../authz/authz.api.js';
import {
  DOCUMENT_DIRECTORY,
  DOCUMENT_SUBJECTS,
  type DocumentDirectory,
} from '../../documents/documents.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { SEALED_READ } from './profile-sections.js';

/** Increment 214 (Q10): person photos are documents in this restricted category. */
export const PHOTO_CATEGORY = 'person-photo';
/** The category permission (`documents.category-person-photo.access`) that shows and changes photos. */
export const PHOTO_ACCESS = documentCategoryPermission(PHOTO_CATEGORY);

/**
 * The photo's document id for a viewer who may see person photos; null otherwise. The web shows the
 * file through the documents download route, which checks the category and the person again.
 */
export function photoOf(row: { photoDocumentId: string | null }, caps: readonly string[]): string | null {
  return caps.includes(PHOTO_ACCESS) ? row.photoDocumentId : null;
}

const PhotoBody = z.object({ documentId: z.string().uuid() }).strict();
type PersonRow = typeof person.$inferSelect;
const CONFLICT = 'Someone else changed this person. Reload and try again.';

/**
 * Increment 214 (C-2.1 photo, owner decision Q10): set, replace or remove a person's photo. The file
 * is uploaded through the documents module (category `person-photo`, subject the person); this only
 * links the person to it. Replacing keeps the earlier document (retention decides); removing only
 * clears the link. Optimistic concurrency on the person version (If-Match, F4); both are audited.
 */
@Injectable()
export class PersonPhotoService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(DOCUMENT_DIRECTORY) private readonly documents: DocumentDirectory,
  ) {}

  set(actor: ActorContext, id: string, version: number, documentId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.writable(tx, id, version, caps);
      const facts = await this.documents.facts(tx, documentId);
      if (
        facts.categoryKey !== PHOTO_CATEGORY ||
        facts.subjectType !== DOCUMENT_SUBJECTS.person ||
        facts.subjectId !== id
      )
        throw new ValidationError('Choose a photo uploaded for this person.', [
          { field: 'documentId', code: 'NOT_A_PHOTO', message: 'Not a photo of this person' },
        ]);
      if (!facts.completed)
        throw new ValidationError('The photo upload is not finished.', [
          { field: 'documentId', code: 'NOT_COMPLETED', message: 'Upload not finished' },
        ]);
      return this.link(tx, row, documentId);
    });
  }

  remove(actor: ActorContext, id: string, version: number, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => this.link(tx, await this.writable(tx, id, version, caps), null));
  }

  private async writable(tx: Tx, id: string, version: number, caps: readonly string[]) {
    if (!caps.includes(PHOTO_ACCESS)) throw new ForbiddenError('You cannot change person photos.');
    const [row] = await tx.db
      .select()
      .from(person)
      .where(and(eq(person.id, id), isNull(person.deletedAt)));
    if (!row || (row.sealedAt && !caps.includes(SEALED_READ))) throw new NotFoundError('Person not found');
    if (row.sealedAt || row.mergedIntoId) throw new ForbiddenError('This person record is read-only.');
    assertVersion(row.version, version);
    return row;
  }

  private async link(tx: Tx, row: PersonRow, documentId: string | null) {
    if (row.photoDocumentId === documentId)
      return { id: row.id, version: row.version, photoDocumentId: documentId };
    const [updated] = await tx.db
      .update(person)
      .set({
        photoDocumentId: documentId,
        version: row.version + 1,
        updatedBy: tx.actor.userId,
        updatedAt: tx.now,
      })
      .where(and(eq(person.id, row.id), eq(person.version, row.version)))
      .returning({ version: person.version });
    if (!updated) throw new ConcurrencyConflictError(CONFLICT);
    await tx.audit({
      action: documentId ? 'person.photo-set' : 'person.photo-removed',
      entityType: 'person',
      entityId: row.id,
      before: { photoDocumentId: row.photoDocumentId },
      after: { photoDocumentId: documentId },
    });
    return { id: row.id, version: updated.version, photoDocumentId: documentId };
  }
}

@Controller('persons')
export class PersonPhotoController {
  constructor(private readonly photos: PersonPhotoService) {}

  @Put(':id/photo')
  @RequirePermission('person.person.use', 'use')
  set(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const { documentId } = parseBody(PhotoBody, b);
    return this.photos.set(a, id, parseIfMatch(ifMatch), documentId, capabilitiesOf(p.permissions));
  }

  @Delete(':id/photo')
  @HttpCode(200)
  @RequirePermission('person.person.use', 'use')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.photos.remove(a, id, parseIfMatch(ifMatch), capabilitiesOf(p.permissions));
  }
}
