import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { AncillaryAdjustments } from './ancillary-adjustments.js';
import { AncillaryPayables } from './ancillary-payables.js';
import { AncillaryPayments } from './ancillary-payments.js';
import { ChildCareCalculator } from './child-care-calculator.js';
import { FinanceCase } from './finance-case.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const code = z.string().regex(/^[a-z][a-z0-9-]*$/);
/** Increment 160: child-care calculator inputs. */
const ChildCareBody = z.object({
  providerType: code,
  unit: code,
  quantity: z.number().int().positive().max(10_000),
  region: code,
});
const AncillaryBody = z.object({
  placementId: z.string().uuid(),
  paymentType: z.string().regex(/^[a-z][a-z0-9-]*$/),
  fromOn: isoDate,
  toOn: isoDate,
  amountCents: z.number().int().positive().max(100_000_000).optional(),
  comments: z.string().trim().max(2000).optional(),
  childCare: ChildCareBody.optional(),
});

const CalculateBody = ChildCareBody.extend({ fromOn: isoDate, toOn: isoDate });

const AdjustmentBody = z.object({
  direction: z.enum(['supplement', 'recovery']),
  amountCents: z.number().int().positive().max(100_000_000),
  reason: z.string().regex(/^[a-z][a-z0-9-]*$/),
  note: z.string().trim().min(10).max(2000),
  // Increment 168 (FD 14 image 11): the service period adjusted, and the finance supervisor.
  serviceFrom: isoDate.optional(),
  serviceTo: isoDate.optional(),
  approverId: z.string().uuid().optional(),
  // Increment 186 (FD 14 image 11): Service/Structure, 1099 Reportable? and 1099 Type.
  serviceStructure: code.optional(),
  reportable1099: z.boolean().optional(),
  type1099: code.optional(),
});

/** Increment 186 (S1 r106): the Ancillary Payment Adjustment search, paged. */
const text = z.string().trim().min(1).max(100).optional();
const PaidQuery = z.object({
  paymentId: text,
  tin: z
    .string()
    .trim()
    .regex(/^[\d-]{9,11}$/)
    .optional(),
  vendorId: text,
  vendorName: text,
  clientId: text,
  clientName: text,
  page: z.coerce.number().int().min(1).max(1000).optional(),
});

/** Ancillary payments for a placement on a service case (increment 47) and their adjustments (48). */
@Controller('finance')
export class AncillaryController {
  constructor(
    private readonly ancillary: AncillaryPayments,
    private readonly adjustments: AncillaryAdjustments,
    private readonly payables: AncillaryPayables,
    private readonly financeCase: FinanceCase,
    private readonly childCare: ChildCareCalculator,
  ) {}

  /** Increment 160: the child-care amount and its trace for a placement, before requesting it. */
  @Post('placements/:placementId/child-care/calculate')
  @RequirePermission('finance.ancillary.use', 'use')
  calculateChildCare(
    @Param('placementId', ParseUUIDPipe) placementId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.childCare.preview(a, placementId, parseBody(CalculateBody, b), capabilitiesOf(p.permissions));
  }

  /** Q47-2: the finance read path into a case, from an approval item (increment 58). */
  @Get('cases/:caseId/summary')
  @RequirePermission('finance.case.read', 'read')
  summary(
    @Param('caseId', ParseUUIDPipe) caseId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.financeCase.summary(a, caseId, capabilitiesOf(p.permissions));
  }

  @Get('ancillary-payments/paid')
  @RequirePermission('finance.payment.read', 'read')
  paid(
    @Query() q: Record<string, unknown>,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.payables.paid(a, parseBody(PaidQuery, q), capabilitiesOf(p.permissions));
  }

  @Post('ancillary-payments/:id/adjustments')
  @RequirePermission('finance.payment.use', 'use')
  adjust(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentActor() a: ActorContext) {
    return this.adjustments.enter(a, id, parseBody(AdjustmentBody, b));
  }

  @Get('cases/:caseId/ancillary-payments')
  @RequirePermission('finance.ancillary.read', 'read')
  list(
    @Param('caseId', ParseUUIDPipe) caseId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.ancillary.view(a, caseId, capabilitiesOf(p.permissions));
  }

  @Post('cases/:caseId/ancillary-payments')
  @RequirePermission('finance.ancillary.use', 'use')
  create(
    @Param('caseId', ParseUUIDPipe) caseId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.ancillary.request(a, caseId, parseBody(AncillaryBody, b), capabilitiesOf(p.permissions));
  }

  @Post('ancillary-payments/:id/transitions/cancel')
  @RequirePermission('finance.ancillary.use', 'use')
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.ancillary.cancel(a, id, capabilitiesOf(p.permissions));
  }
}
