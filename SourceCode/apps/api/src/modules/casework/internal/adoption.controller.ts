import { NotFoundError } from '@ccwis/contracts';
import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { parseIfMatch, parseBody } from '../../../common/zod-body.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { AdoptionService } from './adoption.service.js';
import { AdoptionFamilyFacts } from './adoption-family.js';
import { AdoptionPlanning } from './adoption-planning.js';
import { BreakLinkService } from './break-link.js';
import { assertCanRead, loadCase, SEALED_READ } from './casework.store.js';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const StartBody = z.object({ childPersonId: z.string().uuid() });
const MatchingBody = z.object({
  diligentSearchOn: date.nullable().optional(),
  matchingReviewOn: date.nullable().optional(),
  recruitment: z
    .array(z.string().regex(/^[a-z][a-z0-9-]*$/))
    .max(10)
    .optional(),
  adoptiveProviderId: z.string().uuid().nullable().optional(),
  homeStudyApprovedOn: date.nullable().optional(),
  selectedOn: date.nullable().optional(),
});
const TransitionBody = z.object({ reason: z.string().trim().max(2000).optional() });
const FormBody = z.object({
  // Increment 178: a grid answer (the efforts to place without subsidy) is a list of rows.
  answers: z.record(
    z.union([
      z.string(),
      z.number(),
      z.boolean(),
      z.null(),
      z.array(z.string()),
      z.array(z.record(z.union([z.string(), z.boolean(), z.null()]))),
    ]),
  ),
});
// Increment 281: a sub-step of the adoption planning stop saved on its own (a draft).
const PlanningBody = FormBody.extend({ section: z.enum(['efforts', 'ties', 'narrative']).optional() });
// Increment 281 (ADP3-13): Save as draft keeps the answers given.
const DisclosureBody = FormBody.extend({ draft: z.boolean().optional() });
const BreakLinkBody = z.object({
  courtOrderOn: date,
  // Increment 283: the adoptive name is chosen when the adoption case is created (kept optional).
  adoptiveGivenName: z.string().trim().max(80).optional(),
  adoptiveFamilyName: z.string().trim().max(80).optional(),
  // Increment 189 (ADP-29): Date Agreement Signed, when the subsidy agreement does not give it.
  agreementSignedOn: date.nullable().optional(),
});
// Increment 283 (ADP4-30, ADP4-31): the case worker chosen in Route case, and the new person's name.
const CreateCaseBody = z.object({
  workerId: z.string().uuid(),
  givenName: z.string().trim().max(80).optional(),
  familyName: z.string().trim().max(80).optional(),
});
const FamilyBody = z.object({
  maritalStatus: z
    .string()
    .regex(/^[a-z][a-z0-9-]*$/)
    .nullable()
    .optional(),
  relationship: z
    .array(z.string().regex(/^[a-z][a-z0-9-]*$/))
    .max(4)
    .optional(),
  jurisdiction: z
    .string()
    .regex(/^[a-z][a-z0-9-]*$/)
    .nullable()
    .optional(),
});
const ACTIONS = new Set(['match', 'place', 'finalise', 'withdraw']);

/**
 * Adoption up to finalisation on a service case (increment 21), explicit commands (§6.8). Increment
 * 132 (F4 phase 1): each PUT accepts an optional If-Match with the adoption's version.
 */
@Controller('casework')
export class AdoptionController {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly adoptions: AdoptionService,
    private readonly breakLink: BreakLinkService,
    private readonly family: AdoptionFamilyFacts,
    private readonly planning: AdoptionPlanning,
  ) {}

  @Get('cases/:id/adoptions')
  @RequirePermission('casework.case.read', 'read')
  list(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.uow.run(a, async (tx) => {
      const caps = capabilitiesOf(p.permissions);
      await assertCanRead(tx, await loadCase(tx, id), a, caps);
      // Once the adoption case is created the adoption belongs to the sealed record (Q29-2; 283).
      const rows = (await this.adoptions.list(tx, id)).filter(
        (r) => !r.adoptionCaseId || caps.includes(SEALED_READ),
      );
      const out = [];
      for (const r of rows)
        out.push({
          ...r,
          // Increment 178: the CJAMS adoption planning steps.
          ...(await this.planning.view(tx, r)),
          checks: {
            ...r.checks,
            breakLink: r.status === 'finalised' ? await this.breakLink.checks(tx, r) : [],
          },
          // Increment 189 (ADP-29): the TPR dates, the pre-adoptive placement and the agreement date.
          breakLinkDetails: r.status === 'finalised' ? await this.breakLink.details(tx, r) : null,
        });
      return out;
    });
  }

  @Post('cases/:id/adoptions')
  @RequirePermission('casework.case.use', 'use')
  start(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.adoptions.start(a, id, parseBody(StartBody, b).childPersonId, capabilitiesOf(p.permissions));
  }

  @Put('adoptions/:adoptionId/matching')
  @RequirePermission('casework.case.use', 'use')
  matching(
    @Param('adoptionId', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.adoptions.saveMatching(
      a,
      id,
      parseBody(MatchingBody, b),
      capabilitiesOf(p.permissions),
      parseIfMatch(ifMatch),
    );
  }

  /** Increment 178: the adoption planning steps (form casework.adoption-planning; If-Match). */
  @Put('adoptions/:adoptionId/planning')
  @RequirePermission('casework.case.use', 'use')
  savePlanning(
    @Param('adoptionId', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const body = parseBody(PlanningBody, b);
    return this.planning.save(
      a,
      id,
      body.answers,
      capabilitiesOf(p.permissions),
      parseIfMatch(ifMatch),
      body.section,
    );
  }

  @Put('adoptions/:adoptionId/disclosure')
  @RequirePermission('casework.case.use', 'use')
  disclosure(
    @Param('adoptionId', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const body = parseBody(DisclosureBody, b);
    return this.adoptions.saveDisclosure(
      a,
      id,
      body.answers,
      capabilitiesOf(p.permissions),
      parseIfMatch(ifMatch),
      body.draft ?? false,
    );
  }

  @Post('adoptions/:adoptionId/disclosure/submit')
  @RequirePermission('casework.case.use', 'use')
  submitDisclosure(
    @Param('adoptionId', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.adoptions.submitDisclosure(a, id, capabilitiesOf(p.permissions));
  }

  @Post('adoptions/:adoptionId/transitions/:action')
  @RequirePermission('casework.case.use', 'use')
  transition(
    @Param('adoptionId', ParseUUIDPipe) id: string,
    @Param('action') action: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const body = parseBody(TransitionBody, b ?? {});
    if (!ACTIONS.has(action)) throw new NotFoundError(`Unknown adoption action: ${action}`);
    return this.adoptions.transition(a, id, action, body.reason, capabilitiesOf(p.permissions));
  }

  @Put('adoptions/:adoptionId/family')
  @RequirePermission('casework.case.use', 'use')
  saveFamily(
    @Param('adoptionId', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.family.save(
      a,
      id,
      parseBody(FamilyBody, b),
      capabilitiesOf(p.permissions),
      parseIfMatch(ifMatch),
    );
  }

  @Put('adoptions/:adoptionId/break-link')
  @RequirePermission('casework.case.use', 'use')
  saveBreakLink(
    @Param('adoptionId', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.breakLink.save(
      a,
      id,
      parseBody(BreakLinkBody, b),
      capabilitiesOf(p.permissions),
      parseIfMatch(ifMatch),
    );
  }

  @Post('adoptions/:adoptionId/break-link/submit')
  @RequirePermission('casework.case.use', 'use')
  submitBreakLink(
    @Param('adoptionId', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.breakLink.submit(a, id, capabilitiesOf(p.permissions));
  }

  /** Increment 283 (ADP4-23…ADP4-34, D10): the one Break the link view for the worker and the supervisor. */
  @Get('adoptions/:adoptionId/break-link')
  @RequirePermission('casework.case.read', 'read')
  breakLinkView(
    @Param('adoptionId', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.breakLink.get(a, id, capabilitiesOf(p.permissions));
  }

  /** Increment 283 (ADP4-30): the Route case grid of case workers. */
  @Get('adoptions/:adoptionId/break-link/route-options')
  @RequirePermission('casework.case.use', 'use')
  routeOptions(
    @Param('adoptionId', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.breakLink.routeOptions(a, id, capabilitiesOf(p.permissions));
  }

  /** Increment 283 (ADP4-31, decision Q2): the family worker creates the adoption case. */
  @Post('adoptions/:adoptionId/break-link/adoption-case')
  @RequirePermission('casework.case.use', 'use')
  createAdoptionCase(
    @Param('adoptionId', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.breakLink.createCase(a, id, parseBody(CreateCaseBody, b), capabilitiesOf(p.permissions));
  }
}
