import {
  ConcurrencyConflictError,
  type ErrorDetail,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '@ccwis/contracts';
import { bodyDiagram, bodyMarker } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { FieldCaseKind, FieldCommit, FieldRecord } from '../../../common/field-work.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { documentCategoryPermission } from '../../authz/authz.api.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { Briefcase, RECORD_TYPE } from './briefcase.js';
import { type Envelope, parseOrRefuse } from './command-envelope.js';

/** The restricted category of injury photos and diagram PDFs; saving a diagram needs it (§11.6). */
export const INJURY_CATEGORY = 'injury-media';

/**
 * The body-diagram.save payload (technical documentation §11.2, §11.3; the app's
 * MobileApp/src/features/body-diagram/schema.ts, field for field).
 */
const code = z.string().regex(/^[a-z][a-z0-9-]*$/);
const instant = z.string().datetime({ offset: true });
const shortText = z.string().max(500).nullable();
const longText = z.string().max(4000).nullable();
const size = z.number().finite().positive().nullable();
const Marker = z.object({
  id: z.string().uuid(),
  outline: z.object({ id: code, version: z.number().int().min(1) }),
  view: z.enum(['front', 'back', 'left', 'right', 'head']),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  region: code,
  types: z.array(code).min(1).max(100),
  lengthCm: size,
  widthCm: size,
  colour: shortText,
  pattern: shortText,
  count: z.number().int().min(1).nullable(),
  description: longText,
  childStatement: longText,
  caregiverExplanation: longText,
  observedAt: instant,
  observedBy: z.string().uuid(),
  photoIds: z.array(z.string().uuid()).max(100),
});
const Diagram = z.object({
  id: z.string().uuid(),
  contactId: z.string().uuid(),
  childPersonId: z.string().uuid(),
  previousId: z.string().uuid().nullable(),
  noVisibleInjuries: z.boolean(),
  capturedAt: instant,
  markers: z.array(Marker),
});
type Diagram = z.infer<typeof Diagram>;

/** The worker's messages, as the app words them (MobileApp/src/features/body-diagram/schema.ts). */
const MESSAGES = {
  empty: 'Mark each injury you see, or record "No visible injuries observed".',
  noneButMarked: 'Remove the marks, or clear "No visible injuries observed".',
  unknownCode: (v: string) => `Choose a current value; "${v}" is not one.`,
} as const;

/**
 * Child body diagrams from the device (technical documentation §11; C8; MOB-BODY): the markers are
 * kept as data on versioned outlines so CCWIS can list and redraw them. `body-diagram.save` checks
 * the restricted injury category, the case's work rule, that the note is on the case and the child
 * one of its people (the case module), and the injury codes against the current code tables. A
 * correction names the diagram it replaces, which is kept; a diagram is corrected once. Injury
 * details never go into the audit entry's text, notifications or logs (§11.6).
 */
@Injectable()
export class BodyDiagrams {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly briefcase: Briefcase,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
  ) {}

  async save(
    actor: ActorContext,
    caps: readonly string[],
    env: Envelope,
    commit: FieldCommit,
  ): Promise<FieldRecord> {
    const caseRef = env.caseRef;
    if (!caseRef)
      throw new ValidationError('A body diagram needs a case.', [
        { field: 'caseRef', code: 'REQUIRED', message: 'Name the case.' },
      ]);
    const d = parseOrRefuse(Diagram, env.payload, 'The body diagram is not valid.');
    if (env.recordId !== d.id)
      throw new ValidationError('The record id does not match the diagram.', [
        { field: 'recordId', code: 'INVALID', message: 'Send the diagram id as the record id.' },
      ]);
    if (!caps.includes(documentCategoryPermission(INJURY_CATEGORY)))
      throw new ForbiddenError('You do not have access to body diagrams.');
    await this.briefcase
      .source(caseRef.kind)
      .assertBodyDiagram(actor, caseRef.id, d.contactId, d.childPersonId, caps);
    return this.uow.run(actor, async (tx) => {
      const problems = [...shapeProblems(d), ...(await this.codeProblems(tx, d))];
      if (problems.length) throw new ValidationError('The body diagram is not valid.', problems);
      const [taken] = await tx.db
        .select({ id: bodyDiagram.id })
        .from(bodyDiagram)
        .where(eq(bodyDiagram.id, d.id));
      if (taken) throw new ValidationError('A body diagram with this id already exists.', []);
      if (d.previousId) await this.assertCorrectable(tx, d, caseRef.id);
      await tx.db.insert(bodyDiagram).values({
        id: d.id,
        agencyId: actor.agencyId,
        deviceId: actor.device!.deviceId,
        caseKind: caseRef.kind,
        caseId: caseRef.id,
        contactId: d.contactId,
        childPersonId: d.childPersonId,
        noVisibleInjuries: d.noVisibleInjuries,
        previousId: d.previousId,
        capturedAt: new Date(d.capturedAt),
        createdBy: actor.userId,
        updatedBy: actor.userId,
      });
      if (d.markers.length)
        await tx.db.insert(bodyMarker).values(
          d.markers.map((m) => ({
            id: m.id,
            agencyId: actor.agencyId,
            diagramId: d.id,
            outlineId: m.outline.id,
            outlineVersion: m.outline.version,
            view: m.view,
            x: m.x,
            y: m.y,
            region: m.region,
            types: m.types,
            lengthCm: m.lengthCm,
            widthCm: m.widthCm,
            colour: m.colour,
            pattern: m.pattern,
            count: m.count,
            description: m.description,
            childStatement: m.childStatement,
            caregiverExplanation: m.caregiverExplanation,
            observedAt: new Date(m.observedAt),
            observedBy: m.observedBy,
            photoIds: m.photoIds,
            createdBy: actor.userId,
            updatedBy: actor.userId,
          })),
        );
      await tx.audit({
        action: 'mobile.body-diagram-saved',
        entityType: RECORD_TYPE[caseRef.kind as FieldCaseKind],
        entityId: caseRef.id,
        after: {
          diagramId: d.id,
          contactId: d.contactId,
          previousId: d.previousId,
          markers: d.markers.length,
          noVisibleInjuries: d.noVisibleInjuries,
        },
      });
      const record: FieldRecord = { id: d.id, version: 0 };
      await commit(tx, record);
      return record;
    });
  }

  /** MOB-BODY-08: a correction replaces a diagram of the same note and child, once. */
  private async assertCorrectable(tx: Tx, d: Diagram, caseId: string): Promise<void> {
    const [prev] = await tx.db.select().from(bodyDiagram).where(eq(bodyDiagram.id, d.previousId!));
    if (
      !prev ||
      prev.caseId !== caseId ||
      prev.contactId !== d.contactId ||
      prev.childPersonId !== d.childPersonId
    )
      throw new NotFoundError('The body diagram this corrects was not found.');
    const [newer] = await tx.db
      .select({ id: bodyDiagram.id })
      .from(bodyDiagram)
      .where(eq(bodyDiagram.previousId, prev.id));
    if (newer)
      throw new ConcurrencyConflictError('This body diagram was already corrected. Reload and try again.', [
        { field: 'previousId', code: 'STALE_VERSION', message: 'A newer version of this diagram exists.' },
      ]);
  }

  /** The region and injury types must be current `injury-area` and `injury-characteristic` values. */
  private async codeProblems(tx: Tx, d: Diagram): Promise<ErrorDetail[]> {
    if (!d.markers.length) return [];
    const areas = new Set(await this.codes.keys(tx, 'injury-area'));
    const kinds = new Set(await this.codes.keys(tx, 'injury-characteristic'));
    const out: ErrorDetail[] = [];
    d.markers.forEach((m, i) => {
      if (!areas.has(m.region))
        out.push({
          field: `markers[${i}].region`,
          code: 'UNKNOWN_CODE',
          message: MESSAGES.unknownCode(m.region),
        });
      for (const t of m.types)
        if (!kinds.has(t))
          out.push({ field: `markers[${i}].types`, code: 'UNKNOWN_CODE', message: MESSAGES.unknownCode(t) });
    });
    return out;
  }
}

/** A diagram marks what was seen, or records that nothing was seen, not both and not neither. */
function shapeProblems(d: Diagram): ErrorDetail[] {
  if (d.noVisibleInjuries && d.markers.length)
    return [{ field: 'noVisibleInjuries', code: 'CONFLICTING', message: MESSAGES.noneButMarked }];
  if (!d.noVisibleInjuries && !d.markers.length)
    return [{ field: 'markers', code: 'REQUIRED', message: MESSAGES.empty }];
  return [];
}
