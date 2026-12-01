import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor } from '../../platform/platform.api.js';
import { PersonService } from './person.service.js';
import { ProfileBody } from './profile-body.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const SearchQuery = z.object({
  givenName: z.string().trim().max(80).default(''),
  familyName: z.string().trim().min(1).max(80),
  birthDate: isoDate.optional(),
  /** Increment 128: an identifier that is a definite match (person.match-identifiers). */
  identifierType: z.string().trim().max(40).optional(),
  identifierValue: z.string().trim().max(60).optional(),
});
const CreateBody = z.object({
  givenName: z.string().trim().min(1).max(80),
  familyName: z.string().trim().min(1).max(80),
  birthDate: isoDate.optional(),
  birthDateEstimated: z.boolean().optional(),
  sex: z.string().max(20).optional(),
  phone: z.string().max(30).optional(),
  addressLine: z.string().max(200).optional(),
  city: z.string().max(80).optional(),
  county: z.string().max(80).optional(),
  duplicateReason: z.string().trim().max(500).optional(),
  /** Increment 149 (CJAMS ADD PERSON INVOLVED): the whole profile, saved with the new person. */
  profile: ProfileBody.omit({ givenName: true, familyName: true }).optional(),
});

/** Find or add a person (prototype redesign "Find a person"): search first, then create. */
@Controller('persons')
export class PersonController {
  constructor(private readonly persons: PersonService) {}

  @Get('search')
  @RequirePermission('person.person.read', 'read')
  search(@Query() query: unknown, @CurrentActor() actor: ActorContext) {
    return this.persons.search(actor, parseBody(SearchQuery, query));
  }

  @Get(':id')
  @RequirePermission('person.person.read', 'read')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: ActorContext) {
    return this.persons.get(actor, id);
  }

  @Post()
  @RequirePermission('person.person.use', 'use')
  create(@Body() body: unknown, @CurrentActor() actor: ActorContext) {
    return this.persons.create(actor, parseBody(CreateBody, body));
  }
}
