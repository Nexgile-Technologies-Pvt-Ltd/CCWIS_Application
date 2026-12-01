import { Body, Controller, Get, Headers, Inject, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { contactNoteExtras, contactNoteSettings } from '../../../common/contact-note.js';
import { parseBody, parseIfMatch } from '../../../common/zod-body.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { assertCanRead, loadCase, members } from './casework.store.js';
import { CaseContactNotes } from './contact-notes.js';
import { ContactService } from './contact.service.js';
import { activeRemovals } from './removal.store.js';

const code = z.string().regex(/^[a-z][a-z0-9-]*$/);
const text = (max: number) => z.string().trim().max(max);
const ContactBody = z
  .object({
    type: code,
    // Increment 122 (CJAMS contact notes): several purposes; `purpose` alone still works.
    purpose: code.optional(),
    purposes: z.array(code).max(10).optional(),
    occurredAt: z.string().datetime({ offset: true }),
    endedAt: z.string().datetime({ offset: true }).optional(),
    location: text(200).optional(),
    locationCode: code.optional(),
    direction: z.enum(['initiated', 'received']).optional(),
    completed: z.boolean().optional(),
    participantPersonIds: z.array(z.string().uuid()).min(1),
    subjectPersonIds: z.array(z.string().uuid()).max(50).optional(),
    childSeenAlone: z.boolean().optional(),
    inResidence: z.boolean().optional(),
    narrative: text(20000).min(1),
    // Increment 150 (CJAMS contact notes): travel duration, other persons, rich-text notes.
    ...contactNoteExtras,
  })
  .refine((b) => Boolean(b.purpose) || Boolean(b.purposes?.length), {
    message: 'Choose at least one purpose.',
    path: ['purposes'],
  });
const ReviseBody = z.object({ narrative: text(20000).min(1) });
const PinBody = z.object({ pinned: z.boolean() });

/**
 * Contacts on a service case and the monthly caseworker visits (increment 18). Increment 150 (CJAMS
 * contact notes): change a saved note with its version (SAVE and autosave), pin it, read its history.
 */
@Controller('casework/cases/:id/contacts')
export class ContactController {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly contacts: ContactService,
    private readonly notes: CaseContactNotes,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
  ) {}

  @Get()
  @RequirePermission('casework.case.read', 'read')
  list(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.uow.run(a, async (tx) => {
      const row = await loadCase(tx, id);
      await assertCanRead(tx, row, a, capabilitiesOf(p.permissions));
      let inCare = (await activeRemovals(tx, id))
        .filter((r) => r.status !== 'submitted')
        .map((r) => r.childPersonId);
      // Increment 189 (ADP-41, FD 07 ¶176): an adoption case visits every child on it monthly.
      const standard = await this.defs.decide(tx, 'casework.visit-standard', { caseType: row.caseType });
      if (standard.outputs[0]?.['children'] === 'all')
        inCare = [
          ...new Set([
            ...inCare,
            ...(await members(tx, id)).filter((m) => m.roles.includes('child')).map((m) => m.personId),
          ]),
        ];
      return {
        contacts: await this.contacts.list(tx, id),
        visits: await this.contacts.monthlyVisits(tx, id, inCare),
        settings: await contactNoteSettings(tx, this.defs),
      };
    });
  }

  @Post()
  @RequirePermission('casework.case.use', 'use')
  record(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.contacts.record(a, id, parseBody(ContactBody, b), capabilitiesOf(p.permissions));
  }

  @Put(':contactId')
  @RequirePermission('casework.case.use', 'use')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('contactId', ParseUUIDPipe) contactId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
    @Headers('if-match') ifMatch?: string,
  ) {
    const expected = parseIfMatch(ifMatch);
    const input = parseBody(ContactBody, b);
    return this.notes.update(a, id, contactId, input, expected, capabilitiesOf(p.permissions));
  }

  @Post(':contactId/revise')
  @RequirePermission('casework.case.use', 'use')
  revise(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('contactId', ParseUUIDPipe) contactId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.contacts.revise(
      a,
      id,
      contactId,
      parseBody(ReviseBody, b).narrative,
      capabilitiesOf(p.permissions),
    );
  }

  @Post(':contactId/pin')
  @RequirePermission('casework.case.use', 'use')
  pin(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('contactId', ParseUUIDPipe) contactId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.notes.pin(a, id, contactId, parseBody(PinBody, b).pinned, capabilitiesOf(p.permissions));
  }

  @Get(':contactId/history')
  @RequirePermission('casework.case.read', 'read')
  history(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('contactId', ParseUUIDPipe) contactId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.notes.noteHistory(a, id, contactId, capabilitiesOf(p.permissions));
  }
}
