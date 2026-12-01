import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { Vendors } from './vendors.js';
import { VendorCategories } from './vendor-categories.js';

const VendorBody = z.object({
  legalName: z.string().trim().min(2).max(200),
  tinType: z.string().regex(/^[a-z][a-z0-9-]*$/),
  tin: z
    .string()
    .trim()
    .regex(/^[\d-]{9,11}$/),
  address: z.string().trim().min(5).max(500),
  remittance: z.string().trim().max(500).optional(),
  providerRefId: z.string().uuid().optional(),
  duplicateReason: z.string().trim().max(500).optional(),
  // Increment 186 (FIN-VEN-9): 1099 Reportable and 1099 Type of the payee.
  reportable1099: z.boolean().optional(),
  type1099: z
    .string()
    .regex(/^[a-z][a-z0-9-]*$/)
    .optional(),
  // Increment 187 (FIN-VEN-7): Provider Category, several allowed.
  categories: z
    .array(z.string().regex(/^[a-z][a-z0-9-]*$/))
    .max(10)
    .optional(),
});
const Form1099Body = VendorBody.pick({ reportable1099: true, type1099: true });
const CategoriesBody = z.object({ categories: z.array(z.string().regex(/^[a-z][a-z0-9-]*$/)).max(10) });
const NumberBody = z.object({
  vendorNumber: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9-]{3,30}$/),
});
const ReasonBody = z.object({ reason: z.string().trim().max(2000).optional() });

/** The vendor register (increment 71; D-4 to D-6). */
@Controller('finance/vendors')
export class VendorController {
  constructor(
    private readonly vendors: Vendors,
    private readonly categories: VendorCategories,
  ) {}

  @Get()
  @RequirePermission('finance.vendor.read', 'read')
  list(@CurrentActor() a: ActorContext) {
    return this.vendors.list(a);
  }

  @Get('providers')
  @RequirePermission('finance.vendor.read', 'read')
  providers(@CurrentActor() a: ActorContext) {
    return this.vendors.providerChoices(a);
  }

  @Post()
  @RequirePermission('finance.vendor.use', 'use')
  create(@Body() b: unknown, @CurrentActor() a: ActorContext) {
    return this.vendors.create(a, parseBody(VendorBody, b));
  }

  @Post(':id/transitions/submit')
  @RequirePermission('finance.vendor.use', 'use')
  submit(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.vendors.submit(a, id, capabilitiesOf(p.permissions));
  }

  @Post(':id/vendor-number')
  @RequirePermission('finance.vendor.use', 'use')
  number(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.vendors.recordNumber(
      a,
      id,
      parseBody(NumberBody, b).vendorNumber,
      capabilitiesOf(p.permissions),
    );
  }

  @Post(':id/transitions/:action')
  @RequirePermission('finance.vendor.use', 'use')
  activate(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('action') action: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const which = parseBody(z.enum(['deactivate', 'reactivate']), action);
    return this.vendors.setActive(
      a,
      id,
      which === 'reactivate',
      parseBody(ReasonBody, b).reason,
      capabilitiesOf(p.permissions),
    );
  }

  /** Increment 186 (FIN-VEN-9): the payee's 1099 defaults. */
  @Post(':id/form-1099')
  @RequirePermission('finance.vendor.use', 'use')
  form1099(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentActor() a: ActorContext) {
    return this.vendors.set1099(a, id, parseBody(Form1099Body, b));
  }

  /** Increment 187 (FIN-VEN-7): the vendor's provider categories. */
  @Post(':id/categories')
  @RequirePermission('finance.vendor.use', 'use')
  setCategories(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentActor() a: ActorContext) {
    return this.categories.set(a, id, parseBody(CategoriesBody, b).categories);
  }

  /** D-6: the full tax id, audited. */
  @Post(':id/tin/reveal')
  @RequirePermission('finance.vendor.tin-reveal', 'use')
  reveal(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() a: ActorContext) {
    return this.vendors.reveal(a, id);
  }
}
