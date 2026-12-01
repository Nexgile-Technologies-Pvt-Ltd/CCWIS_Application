import { NotFoundError } from '@ccwis/contracts';
import { guardianship } from '@ccwis/db';
import { Body, Controller, Delete, Get, Headers, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { parseIfMatch, parseBody } from '../../../common/zod-body.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { GAP_SIGNERS, type GapSigner, GuardianshipApplication } from './guardianship-application.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { assertCanRead, loadCase } from './casework.store.js';
import { type GapDocument, GuardianshipDocuments } from './guardianship-documents.js';
import { GuardianshipService } from './guardianship.service.js';
import { GuardianshipDisclosureInfo } from './guardianship-disclosure-info.js';
import { GuardianshipSteps } from './guardianship-steps.js';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const code = z.string().regex(/^[a-z][a-z0-9-]*$/);
const StartBody = z.object({ childPersonId: z.string().uuid() });
const DetailsBody = z.object({
  guardianProviderId: z.string().uuid().nullable().optional(),
  applicationOn: date.nullable().optional(),
  homeStudyOn: date.nullable().optional(),
  disclosureOn: date.nullable().optional(),
  maritalStatus: code.nullable().optional(),
  relationship: z.array(code).max(4).optional(),
  jurisdiction: code.nullable().optional(),
});
const TransitionBody = z.object({ reason: z.string().trim().max(2000).optional() });
/** Increment 270 (GAP2-19, GAP3-9): the closing checklist's worker tick. */
const ClosingBody = z.object({ homeStudyConfirmed: z.boolean().default(false) });
const DocParam = z.enum(['application', 'disclosure']);
const answer = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.null(),
  z.array(z.string()),
  z.array(z.record(z.union([z.string(), z.boolean(), z.null()]))),
]);
// Increment 269: `draft` keeps the answers given without the required checks.
const AnswersBody = z.object({ answers: z.record(answer), draft: z.boolean().optional() });
const GuardiansBody = z.object({
  primaryProviderId: z.string().uuid(),
  secondaryProviderId: z.string().uuid().nullable().optional(),
});
const SignatureBody = z.object({
  method: z.enum(['typed', 'drawn']),
  typedName: z.string().trim().max(200),
  drawnImage: z.string().max(200_000).optional(),
});
const SignerParam = z.enum(GAP_SIGNERS as [GapSigner, ...GapSigner[]]);
const PositionParam = z.enum(['primary', 'secondary']);

/** Guardianship by a relative on a service case (increment 43), explicit commands (§6.8). */
@Controller('casework')
export class GuardianshipController {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly guardianships: GuardianshipService,
    private readonly documents: GuardianshipDocuments,
    private readonly disclosure: GuardianshipDisclosureInfo,
    private readonly steps: GuardianshipSteps,
    private readonly application: GuardianshipApplication,
  ) {}

  @Get('cases/:id/guardianships')
  @RequirePermission('casework.case.read', 'read')
  list(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.uow.run(a, async (tx) => {
      await assertCanRead(tx, await loadCase(tx, id), a, capabilitiesOf(p.permissions));
      const out = [];
      for (const g of await this.guardianships.list(tx, id))
        out.push({
          ...g,
          checks: g.status === 'planning' ? await this.guardianships.checks(tx, g) : [],
          // Increment 178: the CJAMS application, disclosure and closing checklists.
          documents: await this.documents.documents(tx, g),
          // Increment 189 (GAP-14): provider ID, guardians, entered by and the history grid.
          disclosureInfo: await this.disclosure.info(tx, g),
          // Increment 268: the planning steps with their status and lock (the tab links to them).
          steps: await this.steps.steps(tx, g),
          // Increment 269: the application's guardians, signatures, documents rule and history.
          applicationInfo: await this.application.view(tx, g),
        });
      return out;
    });
  }

  /**
   * Increment 268 (GAP1-18, GAP2-7): the planning page's steps (status, lock and its message) and
   * its right rail (child, months with the guardian, plan approval, court order, pending approvals,
   * recent activity), under the case's read rule.
   */
  @Get('guardianships/:gid/steps')
  @RequirePermission('casework.case.read', 'read')
  stepsOf(
    @Param('gid', ParseUUIDPipe) gid: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.uow.run(a, async (tx) => {
      const [row] = await tx.db.select().from(guardianship).where(eq(guardianship.id, gid));
      if (!row) throw new NotFoundError('Guardianship not found');
      await assertCanRead(tx, await loadCase(tx, row.caseId), a, capabilitiesOf(p.permissions));
      return this.steps.view(tx, row);
    });
  }

  @Post('cases/:id/guardianships')
  @RequirePermission('casework.case.use', 'use')
  start(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.guardianships.start(
      a,
      id,
      parseBody(StartBody, b).childPersonId,
      capabilitiesOf(p.permissions),
    );
  }

  @Put('guardianships/:gid')
  @RequirePermission('casework.case.use', 'use')
  details(
    @Param('gid', ParseUUIDPipe) gid: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    // Increment 132 (F4 phase 1): an optional If-Match with the guardianship's version.
    return this.guardianships.saveDetails(
      a,
      gid,
      parseBody(DetailsBody, b),
      capabilitiesOf(p.permissions),
      parseIfMatch(ifMatch),
    );
  }

  /** Increment 178: the GAP application or disclosure checklist answers (If-Match). */
  @Put('guardianships/:gid/:doc')
  @RequirePermission('casework.case.use', 'use')
  saveDocument(
    @Param('gid', ParseUUIDPipe) gid: string,
    @Param('doc') doc: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const which = parseBody(DocParam, doc) as GapDocument;
    const { answers, draft } = parseBody(AnswersBody, b);
    return this.documents.save(
      a,
      gid,
      which,
      answers,
      capabilitiesOf(p.permissions),
      parseIfMatch(ifMatch),
      draft ?? false,
    );
  }

  /** Increment 269 (GAP1-19): the provider(s) chosen in Search Provider give the guardians (If-Match). */
  @Put('guardianships/:gid/application/guardians')
  @RequirePermission('casework.case.use', 'use')
  guardians(
    @Param('gid', ParseUUIDPipe) gid: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.application.chooseGuardians(
      a,
      gid,
      parseBody(GuardiansBody, b),
      capabilitiesOf(p.permissions),
      parseIfMatch(ifMatch),
    );
  }

  /** Increment 269 (GAP1-21, D-1): a typed or drawn signature on the application. */
  @Put('guardianships/:gid/application/signatures/:signer')
  @RequirePermission('casework.case.use', 'use')
  sign(
    @Param('gid', ParseUUIDPipe) gid: string,
    @Param('signer') signer: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.application.sign(
      a,
      gid,
      parseBody(SignerParam, signer),
      parseBody(SignatureBody, b),
      capabilitiesOf(p.permissions),
    );
  }

  @Delete('guardianships/:gid/application/signatures/:signer')
  @RequirePermission('casework.case.use', 'use')
  clearSignature(
    @Param('gid', ParseUUIDPipe) gid: string,
    @Param('signer') signer: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.application.clearSignature(
      a,
      gid,
      parseBody(SignerParam, signer),
      capabilitiesOf(p.permissions),
    );
  }

  /** Increment 269 (GAP1-18): a guardian's full SSN, with the identifier reveal permission (audited). */
  @Post('guardianships/:gid/guardians/:position/ssn')
  @RequirePermission('casework.case.read', 'read')
  revealSsn(
    @Param('gid', ParseUUIDPipe) gid: string,
    @Param('position') position: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.application.revealSsn(
      a,
      gid,
      parseBody(PositionParam, position),
      p.permissions,
      capabilitiesOf(p.permissions),
    );
  }

  @Post('guardianships/:gid/:doc/submit')
  @RequirePermission('casework.case.use', 'use')
  submitDocument(
    @Param('gid', ParseUUIDPipe) gid: string,
    @Param('doc') doc: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.documents.submit(
      a,
      gid,
      parseBody(DocParam, doc) as GapDocument,
      capabilitiesOf(p.permissions),
    );
  }

  /** Increment 270 (Q6): saving the closing checklist grants the guardianship. */
  @Post('guardianships/:gid/closing')
  @RequirePermission('casework.case.use', 'use')
  closing(
    @Param('gid', ParseUUIDPipe) gid: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.documents.saveClosing(a, gid, parseBody(ClosingBody, b ?? {}), capabilitiesOf(p.permissions));
  }

  @Post('guardianships/:gid/transitions/:action')
  @RequirePermission('casework.case.use', 'use')
  transition(
    @Param('gid', ParseUUIDPipe) gid: string,
    @Param('action') action: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    // Increment 270 (Q6): there is no separate Finalise; saving the closing checklist finalises.
    const act = parseBody(z.enum(['withdraw']), action);
    return this.guardianships.transition(
      a,
      gid,
      act,
      parseBody(TransitionBody, b ?? {}).reason,
      capabilitiesOf(p.permissions),
    );
  }
}
