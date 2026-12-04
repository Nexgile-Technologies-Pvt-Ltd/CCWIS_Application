import { ForbiddenError } from '@ccwis/contracts';
import { bodyDiagram, bodyMarker } from '@ccwis/db';
import { Controller, Get, Inject, Injectable, Query } from '@nestjs/common';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { FieldCaseKind } from '../../../common/field-work.js';
import { parseBody } from '../../../common/zod-body.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import {
  documentCategoryPermission,
  RequirePermission,
  satisfies,
  USER_DIRECTORY,
  type UserDirectory,
} from '../../authz/authz.api.js';
import { SUBJECT_ACCESS, type SubjectAccess } from '../../documents/documents.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { INJURY_CATEGORY } from './body-diagrams.js';
import { RECORD_TYPE } from './briefcase.js';

const Which = z.object({
  caseKind: z.enum(['cps', 'service']),
  caseId: z.string().uuid(),
  contactId: z.string().uuid().optional(),
});

/**
 * The read-only body-diagram viewer in the CCWIS web app (technical documentation §11, "Web viewer:
 * read-only, same outlines and coordinates, in the CPS and service case contact-note screens";
 * MOB-BODY-12, C8). A reader needs the restricted injury-media category at "read" and must be able
 * to read the case; who holds the category is decision D12. Each diagram returned is audited as
 * `mobile.body-diagram-viewed`. A corrected diagram names the one that replaced it (`replacedBy`).
 * The worker can copy the regions and types into an allegation on the web (MOB-BODY-09); nothing here
 * changes an allegation.
 */
@Injectable()
export class BodyDiagramViews {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(SUBJECT_ACCESS) private readonly subjects: SubjectAccess,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
  ) {}

  list(actor: ActorContext, principal: Principal, q: z.infer<typeof Which>) {
    if (!satisfies(principal.permissions?.get(documentCategoryPermission(INJURY_CATEGORY)), 'read'))
      throw new ForbiddenError('You do not have access to injury diagrams.');
    return this.uow.run(actor, async (tx) => {
      const kind = q.caseKind as FieldCaseKind;
      await this.subjects.assertCanRead(tx, RECORD_TYPE[kind], q.caseId, principal.permissions);
      const diagrams = await tx.db
        .select()
        .from(bodyDiagram)
        .where(
          and(
            eq(bodyDiagram.caseKind, kind),
            eq(bodyDiagram.caseId, q.caseId),
            ...(q.contactId ? [eq(bodyDiagram.contactId, q.contactId)] : []),
          ),
        )
        .orderBy(desc(bodyDiagram.capturedAt));
      const markers = diagrams.length
        ? await tx.db
            .select()
            .from(bodyMarker)
            .where(
              inArray(
                bodyMarker.diagramId,
                diagrams.map((d) => d.id),
              ),
            )
            .orderBy(asc(bodyMarker.observedAt))
        : [];
      const names = await this.users.names(tx, [...new Set(markers.map((m) => m.observedBy))]);
      for (const d of diagrams)
        await tx.audit({
          action: 'mobile.body-diagram-viewed',
          entityType: 'mobile.body-diagram',
          entityId: d.id,
        });
      return {
        diagrams: diagrams.map((d) => ({
          id: d.id,
          contactId: d.contactId,
          childPersonId: d.childPersonId,
          noVisibleInjuries: d.noVisibleInjuries,
          capturedAt: d.capturedAt.toISOString(),
          previousId: d.previousId,
          replacedBy: diagrams.find((x) => x.previousId === d.id)?.id ?? null,
          markers: markers
            .filter((m) => m.diagramId === d.id)
            .map((m) => ({
              id: m.id,
              outline: { id: m.outlineId, version: m.outlineVersion },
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
              observedAt: m.observedAt.toISOString(),
              observedByName: names[m.observedBy] ?? null,
              photoIds: m.photoIds,
            })),
        })),
      };
    });
  }
}

/** GET /mobile/body-diagrams (the web viewer): any signed-in user; the category and the case decide. */
@Controller('mobile/body-diagrams')
export class BodyDiagramController {
  constructor(private readonly views: BodyDiagramViews) {}

  @Get()
  @RequirePermission('platform.session.read', 'read')
  list(
    @Query() query: unknown,
    @CurrentActor() actor: ActorContext,
    @CurrentPrincipal() principal: Principal,
  ) {
    return this.views.list(actor, principal, parseBody(Which, query));
  }
}
