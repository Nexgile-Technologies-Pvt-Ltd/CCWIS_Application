import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { parseIfMatch, parseBody } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { AppealService } from './appeal.service.js';
import { CaseItemsService } from './case-items.service.js';
import { CompletionService } from './completion.service.js';
import { InvestigationService } from './investigation.service.js';
import { ContactBody } from './investigation-contact-notes.controller.js';
import { InvestigationContactsService } from './investigation-contacts.js';
import { InvestigationViews } from './investigation.views.js';

const code = z.string().regex(/^[a-z][a-z0-9-]*$/);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const text = (max: number) => z.string().trim().max(max);

const ParticipantBody = z.object({
  personId: z.string().uuid(),
  roles: z.array(code).min(1),
  /** Increment 143 (CJAMS Person Role): in-household or other. */
  personRole: code.optional(),
});
const RelationshipBody = z.object({
  personAId: z.string().uuid(),
  personBId: z.string().uuid(),
  type: code,
  isCaregiver: z.boolean().optional(),
});
export const ContactEditBody = z.object({ narrative: text(20000).min(1) });
const SummaryBody = z.object({
  answers: z.record(z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(z.string())])),
});
const FindingBody = z.object({
  allegationId: z.string().uuid(),
  finding: code,
  rationale: text(10000).min(10).optional(),
});
const RequestBody = z.object({
  kind: z.enum(['overdue-reason', 'pathway-change', 'service-connection']),
  reasonCode: code.optional(),
  /** Increment 225: optional for Case Connect (the confirmation sends none); the service checks the rest. */
  note: text(4000).default(''),
  toValue: code.optional(),
  /** Increment 178 (Case Connect): connect to this existing service case of the family. */
  existingCaseId: z.string().uuid().optional(),
});
/** Increment 225 (OOH-D-5): the supervisor's Case Connect choice: a new case (null) or the family's. */
const ConnectDecisionBody = z.object({
  existingCaseId: z.string().uuid().nullable().optional(),
  note: text(2000).optional(),
});
const CompletionBody = z.object({
  delayedClosureReason: text(2000).optional(),
  note: text(2000).optional(),
  recommendation: code.optional(),
  /** Increment 153: CJAMS Status/Disposition "Status *" (cps-completion-status). */
  status: code.optional(),
  supervisorId: z.string().uuid().optional(),
});
const AppealAssignBody = z.object({
  appealWorkerId: z.string().uuid(),
  appellant: text(200).min(1),
  receivedOn: date,
  grounds: text(4000).min(5),
});
// Increment 172: the findings change per allegation (appeal stages, finalize); closing the appeal
// records the overall outcome only.
const AppealDecisionBody = z.object({
  decision: z.enum(['upheld', 'modified', 'overturned']),
  note: text(4000).min(5),
});

/** CPS-IR stages 3–12 on the investigation case (explicit business commands, §6.8). */
@Controller('investigation/cases')
export class InvestigationController {
  constructor(
    private readonly cases: InvestigationService,
    private readonly contacts: InvestigationContactsService,
    private readonly items: CaseItemsService,
    private readonly completion: CompletionService,
    private readonly appeals: AppealService,
    private readonly views: InvestigationViews,
  ) {}

  @Get()
  @RequirePermission('investigation.case.read', 'read')
  list(
    @Query('scope') scope: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
    @Query('expunged') expunged?: string,
  ) {
    const s = parseBody(z.enum(['mine', 'team', 'appeals', 'appealable']).default('mine'), scope);
    // Increment 172: "Show expunged cases" (honoured only for holders of investigation.expunged.read).
    return this.views.list(a, s, capabilitiesOf(p.permissions), expunged === 'true');
  }

  @Get(':id')
  @RequirePermission('investigation.case.read', 'read')
  get(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.views.view(a, id, capabilitiesOf(p.permissions));
  }

  @Post(':id/transitions/accept')
  @RequirePermission('investigation.case.use', 'use')
  accept(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.cases.accept(a, id, capabilitiesOf(p.permissions));
  }

  @Post(':id/participants')
  @RequirePermission('investigation.case.use', 'use')
  addParticipant(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.cases.addParticipant(a, id, parseBody(ParticipantBody, b), capabilitiesOf(p.permissions));
  }

  @Post(':id/relationships')
  @RequirePermission('investigation.case.use', 'use')
  addRelationship(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.cases.addRelationship(a, id, parseBody(RelationshipBody, b), capabilitiesOf(p.permissions));
  }

  @Post(':id/contacts')
  @RequirePermission('investigation.case.use', 'use')
  recordContact(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.contacts.record(a, id, parseBody(ContactBody, b), capabilitiesOf(p.permissions));
  }

  @Post(':id/contacts/:contactId/revise')
  @RequirePermission('investigation.case.use', 'use')
  reviseContact(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('contactId', ParseUUIDPipe) contactId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.contacts.edit(
      a,
      id,
      contactId,
      parseBody(ContactEditBody, b).narrative,
      capabilitiesOf(p.permissions),
    );
  }

  @Put(':id/summary')
  @RequirePermission('investigation.case.use', 'use')
  summary(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
    @Headers('if-match') ifMatch?: string,
  ) {
    const { answers } = parseBody(SummaryBody, b);
    return this.items.saveSummary(a, id, answers, capabilitiesOf(p.permissions), parseIfMatch(ifMatch));
  }

  /** Increment 178 (Case Connect): the family's open service cases the request may connect to. */
  @Get(':id/connectable-cases')
  @RequirePermission('investigation.case.use', 'use')
  connectable(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.items.connectable(a, id, capabilitiesOf(p.permissions));
  }

  /** Increment 225 (OOH-D-1, 2): the Case Connect dialog's facts (request, precondition, family cases). */
  @Get(':id/case-connect')
  @RequirePermission('investigation.case.read', 'read')
  caseConnect(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.items.connectStatus(a, id, capabilitiesOf(p.permissions));
  }

  /** Increment 225 (OOH-D-5): the supervisor connects a new or existing service case (approves). */
  @Post(':id/requests/:requestId/connect')
  @RequirePermission('investigation.case.approve', 'use')
  connect(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('requestId', ParseUUIDPipe) requestId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.items.connectDecision(
      a,
      id,
      requestId,
      parseBody(ConnectDecisionBody, b ?? {}),
      capabilitiesOf(p.permissions),
    );
  }

  @Post(':id/requests')
  @RequirePermission('investigation.case.use', 'use')
  request(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.items.submitRequest(a, id, parseBody(RequestBody, b), capabilitiesOf(p.permissions));
  }

  @Post(':id/findings')
  @RequirePermission('investigation.case.use', 'use')
  finding(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.cases.recordFinding(a, id, parseBody(FindingBody, b), capabilitiesOf(p.permissions));
  }

  @Post(':id/transitions/request-completion')
  @RequirePermission('investigation.case.use', 'use')
  requestCompletion(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.completion.requestCompletion(
      a,
      id,
      parseBody(CompletionBody, b ?? {}),
      capabilitiesOf(p.permissions),
    );
  }

  @Post(':id/transitions/assign-appeal')
  @RequirePermission('investigation.case.assign', 'use')
  assignAppeal(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.appeals.assignAppeal(a, id, parseBody(AppealAssignBody, b), capabilitiesOf(p.permissions));
  }

  @Post(':id/transitions/decide-appeal')
  @RequirePermission('appeal.case.use', 'use')
  decideAppeal(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.appeals.decideAppeal(a, id, parseBody(AppealDecisionBody, b), capabilitiesOf(p.permissions));
  }
}
