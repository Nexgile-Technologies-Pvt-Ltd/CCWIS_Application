import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { z } from 'zod';
import { parseIfMatch, parseBody } from '../../../common/zod-body.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor } from '../../platform/platform.api.js';
import { ProviderDirectoryService } from './provider.directory.js';
import { ProviderHouseholds } from './provider-household.js';
import { ProviderSync } from './provider-sync.js';
import { SearchAttributesBody } from './provider-search.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const code = z.string().regex(/^[a-z][a-z0-9-]*$/);
const HouseholdBody = z.object({
  maritalStatus: code.nullable(),
  members: z
    .array(
      z.object({
        externalId: z.string().trim().min(1).max(100),
        caregiverPosition: z.union([z.literal(1), z.literal(2)]).nullable(),
        givenName: z.string().trim().min(1).max(100),
        familyName: z.string().trim().min(1).max(100),
        birthDate: isoDate.nullable(),
        // Increment 269 (GAP1-18): the caregiver's social security number (optional).
        ssn: z
          .string()
          .trim()
          .regex(/^[A-Za-z0-9-]{4,20}$/)
          .nullable()
          .optional(),
        sex: code.nullable(),
        races: z.array(code).max(7),
        ethnicity: code.nullable(),
        tribalMembership: z.enum(['yes', 'no', 'unknown']).nullable(),
        fromOn: isoDate,
        toOn: isoDate.nullable(),
      }),
    )
    .max(20),
});

const SyncBody = z.object({
  name: z.string().trim().min(2).max(200),
  type: code,
  licenceStatus: code,
  capacity: z.number().int().min(0).max(500),
  county: z.string().trim().max(100).nullable(),
  address: z.string().trim().max(300).nullable().optional(),
  searchAttributes: SearchAttributesBody.optional(),
  // Increment 250 (spec part B, B6): the PLACEMENT DETAILS and the Search Provider result columns.
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9 ().-]{7,20}$/, 'Enter a phone number of 7 to 20 digits and separators.')
    .nullable()
    .optional(),
  organizationName: z.string().trim().max(200).nullable().optional(),
  primaryWorker: z.string().trim().max(200).nullable().optional(),
  programName: z.string().trim().max(200).nullable().optional(),
  preferred: z.boolean().optional(),
  category: code.nullable().optional(),
  kinshipChildPersonIds: z.array(z.string().uuid()).max(50).nullable().optional(),
});

/** Provider search for placement (read model only; the provider product owns the record). */
@Controller('provider')
export class ProviderController {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly directory: ProviderDirectoryService,
    private readonly households: ProviderHouseholds,
    private readonly sync: ProviderSync,
  ) {}

  /**
   * The provider interface: the provider product's record and licensing decisions (Q56, D-7).
   * Increment 132 (F4 phase 1): an upsert; If-Match is checked only when the record exists.
   */
  @Put('providers/by-external-id/:externalId')
  @RequirePermission('provider.provider.sync', 'use')
  upsert(
    @Param('externalId') externalId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @Headers('if-match') ifMatch?: string,
  ) {
    const id = parseBody(z.string().trim().min(1).max(100), externalId);
    return this.sync.upsert(a, id, parseBody(SyncBody, b), parseIfMatch(ifMatch));
  }

  @Get('providers')
  @RequirePermission('provider.provider.read', 'read')
  list(@CurrentActor() a: ActorContext) {
    return this.uow.run(a, (tx) => this.directory.list(tx));
  }

  /** Increment 250 (B6): one provider with its placement details (phone, organization, primary worker). */
  @Get('providers/:id')
  @RequirePermission('provider.provider.read', 'read')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() a: ActorContext) {
    return this.uow.run(a, (tx) => this.directory.get(tx, id));
  }

  /** The household from the provider interface (Q38-1; increment 56). */
  @Put('providers/:id/household')
  @RequirePermission('provider.household.use', 'use')
  household(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.households.update(a, id, parseBody(HouseholdBody, b), parseIfMatch(ifMatch));
  }
}
