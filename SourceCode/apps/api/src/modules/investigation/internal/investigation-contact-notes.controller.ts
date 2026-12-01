import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { contactNoteExtras } from '../../../common/contact-note.js';
import { parseBody, parseIfMatch } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { InvestigationContactNotes } from './investigation-contact-notes.js';

const code = z.string().regex(/^[a-z][a-z0-9-]*$/);
const text = (max: number) => z.string().trim().max(max);

/** A contact note on a CPS case (increment 89; increment 150 adds travel, other persons and rich notes). */
export const ContactBody = z.object({
  type: code,
  occurredAt: z.string().datetime({ offset: true }),
  location: text(200).optional(),
  participantPersonIds: z.array(z.string().uuid()).min(1),
  childSeenAlone: z.boolean().optional(),
  narrative: text(20000).min(1),
  // Increment 89 (CJAMS contact notes).
  purposes: z.array(code).max(20).optional(),
  locationCode: code.optional(),
  endedAt: z.string().datetime({ offset: true }).optional(),
  direction: code.optional(),
  completed: z.boolean().optional(),
  subjectPersonIds: z.array(z.string().uuid()).max(30).optional(),
  ...contactNoteExtras,
});
const PinBody = z.object({ pinned: z.boolean() });

/**
 * Increment 150 (CJAMS contact notes on the CPS case): change a saved note (SAVE and autosave, with
 * the note's version in If-Match), pin it, and read its history.
 */
@Controller('investigation/cases')
export class InvestigationContactNotesController {
  constructor(private readonly notes: InvestigationContactNotes) {}

  @Put(':id/contacts/:contactId')
  @RequirePermission('investigation.case.use', 'use')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('contactId', ParseUUIDPipe) contactId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
    @Headers('if-match') ifMatch?: string,
  ) {
    const expected = parseIfMatch(ifMatch);
    return this.notes.update(
      a,
      id,
      contactId,
      parseBody(ContactBody, b),
      expected,
      capabilitiesOf(p.permissions),
    );
  }

  @Post(':id/contacts/:contactId/pin')
  @RequirePermission('investigation.case.use', 'use')
  pin(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('contactId', ParseUUIDPipe) contactId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.notes.pin(a, id, contactId, parseBody(PinBody, b).pinned, capabilitiesOf(p.permissions));
  }

  @Get(':id/contacts/:contactId/history')
  @RequirePermission('investigation.case.read', 'read')
  history(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('contactId', ParseUUIDPipe) contactId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.notes.noteHistory(a, id, contactId, p.permissions);
  }
}
