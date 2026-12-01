import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { parseBody, parseIfMatch } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { sectionKey, SECTIONS } from './profile-sections.js';
import { ProfileService } from './profile.service.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const code = z.string().trim().min(1).max(64);
const DemographicsBody = z.object({
  givenName: z.string().trim().min(1).max(80),
  familyName: z.string().trim().min(1).max(80),
  birthDate: isoDate.nullish(),
  birthDateEstimated: z.boolean().optional(),
  sex: z.string().max(20).nullish(),
  primaryLanguage: code.nullish(),
  interpreterNeeded: z.boolean().optional(),
  races: z.array(code).max(10).optional(),
  ethnicity: code.nullish(),
  tribalAffiliation: z.string().trim().max(120).nullish(),
  priorAdoption: code.nullish(),
  priorAdoptionOn: isoDate.nullish(),
  priorAdoptionIntercountry: z.boolean().nullish(),
  priorGuardianship: code.nullish(),
  priorGuardianshipOn: isoDate.nullish(),
  deathDate: isoDate.nullish(),
});
const RemoveBody = z.object({ reason: z.string().trim().min(5).max(500) });

/** The person profile (increment 10): demographics and history sections, explicit commands (§6.8). */
@Controller('persons')
export class PersonProfileController {
  constructor(private readonly profiles: ProfileService) {}

  @Get(':id/profile')
  @RequirePermission('person.person.read', 'read')
  profile(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.profiles.profile(a, id, capabilitiesOf(p.permissions));
  }

  @Put(':id')
  @RequirePermission('person.person.use', 'use')
  demographics(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
  ) {
    return this.profiles.updateDemographics(a, id, parseIfMatch(ifMatch), parseBody(DemographicsBody, b));
  }

  @Post(':id/sections/:section')
  @RequirePermission('person.person.use', 'use')
  add(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('section') section: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const key = parseBody(sectionKey, section);
    const body = parseBody(SECTIONS[key].body, b) as Record<string, unknown>;
    return this.profiles.addItem(a, id, key, body, capabilitiesOf(p.permissions));
  }

  @Put(':id/sections/:section/:itemId')
  @RequirePermission('person.person.use', 'use')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('section') section: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const key = parseBody(sectionKey, section);
    const body = parseBody(SECTIONS[key].body, b) as Record<string, unknown>;
    const version = parseIfMatch(ifMatch);
    return this.profiles.updateItem(a, id, key, itemId, body, capabilitiesOf(p.permissions), version);
  }

  @Post(':id/sections/:section/:itemId/remove')
  @RequirePermission('person.person.use', 'use')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('section') section: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const key = parseBody(sectionKey, section);
    return this.profiles.removeItem(
      a,
      id,
      key,
      itemId,
      parseBody(RemoveBody, b).reason,
      capabilitiesOf(p.permissions),
    );
  }

  /** Increment 149 (CJAMS "Current Address" radio on the address cards). */
  @Post(':id/addresses/:itemId/current')
  @RequirePermission('person.person.use', 'use')
  current(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @CurrentActor() a: ActorContext,
  ) {
    return this.profiles.setCurrentAddress(a, id, itemId);
  }

  @Post(':id/identifiers/:itemId/reveal')
  @RequirePermission('person.person.read', 'read')
  reveal(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.profiles.reveal(a, id, itemId, capabilitiesOf(p.permissions));
  }
}
