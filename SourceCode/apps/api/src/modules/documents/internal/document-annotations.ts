import { ForbiddenError, ValidationError } from '@ccwis/contracts';
import { documentAnnotation } from '@ccwis/db';
import { Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { type FieldCommit, type FieldRecord, savingRecord } from '../../../common/field-work.js';
import { parseBody } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import type { Principal } from '../../platform/platform.api.js';
import { DocumentAccess } from './document-access.js';

/**
 * The file.annotate payload (API contract §9; the app's MobileApp/src/features/media/annotations.ts,
 * field for field): marks in fractions (0 to 1) of the photo's width and height.
 */
const Coord = z.number().min(0).max(1);
const Point = z.tuple([Coord, Coord]);
const Colour = z.enum(['#d83933', '#ffbe2e', '#00bde3', '#ffffff', '#1b1b1b']);
const Width = z.number().min(0.001).max(0.05);
const Shape = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('path'),
    points: z.array(Point).min(2).max(2000),
    colour: Colour,
    width: Width,
  }),
  z.object({ kind: z.literal('arrow'), from: Point, to: Point, colour: Colour, width: Width }),
  z.object({
    kind: z.literal('ellipse'),
    center: Point,
    rx: Coord,
    ry: Coord,
    colour: Colour,
    width: Width,
  }),
]);
const AnnotateBody = z.object({
  documentId: z.string().uuid(),
  shapes: z.array(Shape).max(100),
  label: z.string().trim().max(200).nullable(),
  comment: z.string().trim().max(2000).nullable(),
});

/**
 * Photo annotations (C20; MOB-ATT-07): marks, a label and a comment kept beside a completed photo,
 * which never changes. The annotation's id is the one the device made; saving it again replaces its
 * marks and raises its version. The user needs the photo's category at "use" and must be able to
 * read its record, as for any change to a document; only the worker who made an annotation changes it.
 */
@Injectable()
export class DocumentAnnotations {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly access: DocumentAccess,
  ) {}

  async annotate(
    actor: ActorContext,
    principal: Principal,
    annotationId: string,
    payload: unknown,
    commit: FieldCommit,
  ): Promise<FieldRecord> {
    const input = parseBody(AnnotateBody, payload);
    const saved = savingRecord(actor, commit, (tx) => this.read(tx, annotationId));
    await this.uow.run(saved.actor, async (tx) => {
      const { doc } = await this.access.load(tx, input.documentId, principal, 'use');
      if (!doc.completedAt)
        throw new ValidationError('The photo has not been uploaded yet.', [
          { field: 'documentId', code: 'NOT_UPLOADED', message: 'Upload the photo first.' },
        ]);
      if (!doc.contentType.startsWith('image/'))
        throw new ValidationError('Only photos can be annotated.', [
          { field: 'documentId', code: 'NOT_A_PHOTO', message: 'Only photos can be annotated.' },
        ]);
      const [existing] = await tx.db
        .select()
        .from(documentAnnotation)
        .where(eq(documentAnnotation.id, annotationId))
        .for('update');
      if (existing && existing.documentId !== doc.id)
        throw new ValidationError('This annotation belongs to another photo.', [
          { field: 'documentId', code: 'OTHER_PHOTO', message: 'This annotation belongs to another photo.' },
        ]);
      if (existing && existing.createdBy !== actor.userId)
        throw new ForbiddenError('Only the worker who made this annotation changes it.');
      const marks = { shapes: input.shapes, label: input.label || null, comment: input.comment || null };
      if (existing)
        await tx.db
          .update(documentAnnotation)
          .set({ ...marks, version: existing.version + 1, updatedBy: actor.userId, updatedAt: tx.now })
          .where(eq(documentAnnotation.id, annotationId));
      else
        await tx.db.insert(documentAnnotation).values({
          id: annotationId,
          agencyId: actor.agencyId,
          documentId: doc.id,
          ...marks,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        });
      // The photo's own trail; the marks and words are in the annotation's row audit.
      await tx.audit({
        action: existing ? 'document.annotation-changed' : 'document.annotated',
        entityType: 'documents.document',
        entityId: doc.id,
        after: { annotationId, marks: input.shapes.length },
      });
    });
    return saved.record();
  }

  private async read(tx: Tx, id: string): Promise<FieldRecord> {
    const [row] = await tx.db
      .select({ version: documentAnnotation.version, documentId: documentAnnotation.documentId })
      .from(documentAnnotation)
      .where(eq(documentAnnotation.id, id));
    if (!row) throw new Error(`Annotation ${id} was not saved`);
    return { id, version: row.version, documentId: row.documentId };
  }
}
