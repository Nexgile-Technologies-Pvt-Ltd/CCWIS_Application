import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { APPROVAL_DECIDE } from '../../workflow/workflow.api.js';
import { PurchaseApprovalLists } from './purchase-approval-lists.js';
import { PurchaseAuthorizations } from './purchase-authorizations.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const code = z.string().regex(/^[a-z0-9][a-z0-9-]*$/);
const PurchaseBody = z.object({
  childPersonId: z.string().uuid().optional(),
  planItemId: z.string().uuid().optional(),
  // Increment 168: the vendor from the register (free text only where the agency allows it).
  vendorId: z.string().uuid().optional(),
  vendor: z.string().trim().min(2).max(200).optional(),
  service: z.string().trim().min(3).max(500),
  amountCents: z.number().int().positive().max(100_000_000),
  neededOn: isoDate.optional(),
  // Increment 168 (FD 14 image 1): the service period and the justification.
  startOn: isoDate.optional(),
  endOn: isoDate.optional(),
  justification: z.string().trim().max(2000).optional(),
  // Increment 186 (FIN-PA-1): the service log entry (Service ID).
  serviceLogId: z.string().uuid().optional(),
  // Increment 238 (OOH-42): Fiscal Category Code*, the supervisor note, and SAVE without sending.
  fiscalCategory: code.optional(),
  supervisorNote: z.string().trim().max(2000).optional(),
  save: z.boolean().optional(),
});
/** Increment 168: the funding approval on the record, with the fiscal category code. */
const FundingBody = z.object({
  fiscalCategory: code,
  decision: z.enum(['approve', 'return']),
  note: z.string().trim().max(2000).optional(),
});
/** Increment 238 (OOH-44): Approve (with the next approver), Return or Deny on the record page. */
const DecisionBody = z.object({
  decision: z.enum(['approve', 'return', 'deny']),
  note: z.string().trim().max(2000).optional(),
  assignTo: z.string().uuid().optional(),
  fiscalCategory: code.optional(),
  paymentMethod: code.optional(),
});
const StageQuery = z.object({ stage: z.enum(['funding', 'payment']) });

/** Purchase authorizations (flex funds) on a service case (increment 45). */
@Controller('finance')
export class PurchaseAuthorizationController {
  constructor(
    private readonly purchases: PurchaseAuthorizations,
    private readonly lists: PurchaseApprovalLists,
  ) {}

  @Get('cases/:caseId/purchase-authorizations')
  @RequirePermission('finance.pa.read', 'read')
  list(
    @Param('caseId', ParseUUIDPipe) caseId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.purchases.view(a, caseId, capabilitiesOf(p.permissions));
  }

  @Post('cases/:caseId/purchase-authorizations')
  @RequirePermission('finance.pa.use', 'use')
  create(
    @Param('caseId', ParseUUIDPipe) caseId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.purchases.request(a, caseId, parseBody(PurchaseBody, b), capabilitiesOf(p.permissions));
  }

  @Post('purchase-authorizations/:id/funding')
  @RequirePermission('finance.pa.approve-fiscal', 'use')
  fund(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.purchases.fund(a, id, parseBody(FundingBody, b), capabilitiesOf(p.permissions));
  }

  @Post('purchase-authorizations/:id/transitions/cancel')
  @RequirePermission('finance.pa.use', 'use')
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.purchases.cancel(a, id, capabilitiesOf(p.permissions));
  }

  /** Increment 238 (Send for approval): a saved request goes to the case supervisor. */
  @Post('purchase-authorizations/:id/transitions/submit')
  @RequirePermission('finance.pa.use', 'use')
  submit(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.purchases.submit(a, id, capabilitiesOf(p.permissions));
  }

  /** Increment 238: the decision on the record page; the level's approver roles decide who may. */
  @Post('purchase-authorizations/:id/decision')
  @RequirePermission(APPROVAL_DECIDE, 'use')
  decide(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.purchases.decide(a, id, parseBody(DecisionBody, b), capabilitiesOf(p.permissions));
  }

  /** Increment 238 (pick a user, Route Funding Approval): who the next level can go to. */
  @Get('purchase-authorizations/:id/next-approvers')
  @RequirePermission(APPROVAL_DECIDE, 'use')
  nextApprovers(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.purchases.nextApprovers(a, id, capabilitiesOf(p.permissions));
  }

  /** Increment 238 (OOH-44): the Funding approval and Payment approval sub-tabs. */
  @Get('purchase-approvals')
  @RequirePermission('finance.pa.read', 'read')
  approvals(
    @Query() q: Record<string, unknown>,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.lists.list(a, parseBody(StageQuery, q).stage, capabilitiesOf(p.permissions));
  }
}
