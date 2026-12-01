import { NotFoundError, ValidationError } from '@ccwis/contracts';
import { caseQuickPerson } from '@ccwis/db';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import {
  Body,
  Controller,
  Get,
  Inject,
  Injectable,
  type OnModuleInit,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import type { OpenServiceCase } from '../../intake/intake.api.js';
import { QUICK_PERSON_LOG, type QuickPersonActivity, type QuickPersonLog } from '../../person/person.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import {
  addHours,
  APPROVAL_QUEUE,
  APPROVAL_REGISTRY,
  type ApprovalDecision,
  type ApprovalQueue,
  type ApprovalRegistry,
  DEFINITION_READER,
  type DefinitionReader,
  type PendingApproval,
} from '../../workflow/workflow.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { AddBody, CaseMembersService } from './case-members.js';
import { assertFamilyWorker, loadCase, members } from './casework.store.js';

const WORKFLOW = 'casework.quick-person';
const KIND = 'casework.quick-person-removal';
type Card = typeof caseQuickPerson.$inferSelect;

/**
 * Increment 190 (ROH-27; CJAMS Risk of Harm document, Note under image7): the intake's quick person
 * cards on the service case it opened. The family worker completes a card (the person found or
 * added in the person index joins the case with their roles) or asks to remove an incorrect card;
 * the removal waits for the supervisor in the approval queue (`casework.quick-person` workflow).
 */
@Injectable()
export class CaseQuickPersons implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly memberService: CaseMembersService,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    @Inject(QUICK_PERSON_LOG) private readonly quickLog: QuickPersonLog,
  ) {}

  onModuleInit(): void {
    this.registry.register({ kinds: [KIND], decide: (tx, r, d, n, a) => this.decide(tx, r, d, n, a) });
  }

  /** The cards the intake hands over when it opens the case. */
  async carry(tx: Tx, caseId: string, cards: OpenServiceCase['quickPersons']): Promise<void> {
    if (!cards?.length) return;
    const { definition, version } = await this.defs.currentWorkflow(tx, WORKFLOW);
    for (const c of cards) {
      const [row] = await tx.db
        .insert(caseQuickPerson)
        .values({
          agencyId: tx.actor.agencyId,
          caseId,
          intakeCardId: c.quickPersonId,
          givenName: c.givenName,
          familyName: c.familyName,
          birthDate: c.birthDate,
          age: c.age,
          sex: c.sex,
          roles: [...c.roles],
          status: definition.initial,
          workflowVersion: version,
          createdBy: tx.actor.userId,
          updatedBy: tx.actor.userId,
        })
        .returning();
      await this.logQuick(tx, row!, 'carried');
    }
  }

  /** Increment 213 (C-1.2): an entry of the quick person history on the case. */
  private logQuick(tx: Tx, card: Card, activity: QuickPersonActivity, personId = card.personId) {
    return this.quickLog.record(tx, {
      recordType: SERVICE_CASE_RECORD,
      recordId: card.caseId,
      cardId: card.id,
      givenName: card.givenName,
      familyName: card.familyName,
      personId,
      activity,
    });
  }

  list(tx: Tx, caseId: string) {
    return tx.db
      .select()
      .from(caseQuickPerson)
      .where(and(eq(caseQuickPerson.caseId, caseId), isNull(caseQuickPerson.deletedAt)))
      .orderBy(asc(caseQuickPerson.createdAt));
  }

  view(actor: ActorContext, caseId: string) {
    return this.uow.run(actor, async (tx) => {
      await loadCase(tx, caseId);
      return (await this.list(tx, caseId)).map((c) => ({
        id: c.id,
        version: c.version,
        givenName: c.givenName,
        familyName: c.familyName,
        birthDate: c.birthDate,
        age: c.age,
        sex: c.sex,
        roles: c.roles,
        status: c.status,
        personId: c.personId,
        removalReason: c.removalReason,
        decidedAt: c.decidedAt?.toISOString() ?? null,
      }));
    });
  }

  /** The worker completes the card: the person joins the case (or is already on it). */
  complete(
    actor: ActorContext,
    caseId: string,
    cardId: string,
    input: z.infer<typeof AddBody>,
    caps: readonly string[],
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadCase(tx, caseId);
      assertFamilyWorker(row, actor.userId, caps);
      const card = await this.card(tx, caseId, cardId);
      const to = await this.move(tx, card, 'complete', { userId: actor.userId, roles: caps });
      if (!(await members(tx, caseId)).some((m) => m.personId === input.personId))
        await this.memberService.addIn(tx, row, input);
      await this.save(tx, card, { status: to, personId: input.personId });
      await this.logQuick(tx, card, 'completed', input.personId);
      await tx.audit({
        action: 'casework.quick-person-completed',
        entityType: SERVICE_CASE_RECORD,
        entityId: caseId,
        after: { cardId, personId: input.personId },
      });
      return { id: cardId, status: to };
    });
  }

  /** The worker asks to remove an incorrect card; the supervisor decides in the approval queue. */
  requestRemoval(
    actor: ActorContext,
    caseId: string,
    cardId: string,
    reason: string,
    caps: readonly string[],
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadCase(tx, caseId);
      assertFamilyWorker(row, actor.userId, caps);
      const card = await this.card(tx, caseId, cardId);
      const to = await this.move(tx, card, 'request-removal', { userId: actor.userId, roles: caps });
      await this.save(tx, card, { status: to, removalReason: reason });
      await this.logQuick(tx, card, 'removal-requested');
      await this.approvals.submit(tx, {
        subjectType: 'casework.quick-person',
        subjectId: card.id,
        recordType: SERVICE_CASE_RECORD,
        recordId: caseId,
        kind: KIND,
        title: `Remove quick person card · ${row.caseNumber}`,
        summary: `${card.givenName} ${card.familyName}: ${reason}`,
        dueAt: addHours(tx.now, 48),
        assignedTo: row.supervisorId,
      });
      await tx.audit({
        action: 'casework.quick-person-removal-requested',
        entityType: SERVICE_CASE_RECORD,
        entityId: caseId,
        after: { cardId, reason },
      });
      return { id: cardId, status: to };
    });
  }

  private async decide(
    tx: Tx,
    request: PendingApproval,
    decision: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ) {
    const [card] = await tx.db
      .select()
      .from(caseQuickPerson)
      .where(eq(caseQuickPerson.id, request.subjectId));
    if (!card) throw new NotFoundError('Quick person card not found');
    const action = decision === 'approve' ? 'approve-removal' : 'reject-removal';
    const definition = await this.defs.workflowAt(tx, WORKFLOW, card.workflowVersion);
    if (action === 'approve-removal') assertCanApprove(definition, action, request.submittedBy, actor);
    const to = await this.move(tx, card, action, actor);
    // A removed card stays listed (history); its person never joined the case.
    await this.save(tx, card, { status: to, decidedBy: actor.userId, decidedAt: tx.now });
    await this.logQuick(tx, card, to === 'removed' ? 'removed' : 'removal-rejected');
    await tx.audit({
      action: `casework.quick-person-${to === 'removed' ? 'removed' : 'removal-rejected'}`,
      entityType: SERVICE_CASE_RECORD,
      entityId: card.caseId,
      after: { cardId: card.id, note: note ?? null },
    });
  }

  private async move(tx: Tx, card: Card, action: string, actor: Actor): Promise<string> {
    const definition = await this.defs.workflowAt(tx, WORKFLOW, card.workflowVersion);
    return planTransition(definition, card.status, action, actor).to;
  }

  private async card(tx: Tx, caseId: string, cardId: string): Promise<Card> {
    const [card] = await tx.db
      .select()
      .from(caseQuickPerson)
      .where(
        and(
          eq(caseQuickPerson.id, cardId),
          eq(caseQuickPerson.caseId, caseId),
          isNull(caseQuickPerson.deletedAt),
        ),
      );
    if (!card) throw new NotFoundError('Quick person card not found');
    return card;
  }

  private async save(tx: Tx, card: Card, changes: Partial<Card>): Promise<void> {
    const [saved] = await tx.db
      .update(caseQuickPerson)
      .set({ ...changes, version: card.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(caseQuickPerson.id, card.id), eq(caseQuickPerson.version, card.version)))
      .returning({ id: caseQuickPerson.id });
    if (!saved) throw new ValidationError('Someone else changed this card. Reload it.');
  }
}

const RemovalBody = z.object({ reason: z.string().trim().min(5).max(2000) });

/** Increment 190 (ROH-27): the quick person cards of a service case. */
@Controller('casework')
export class CaseQuickPersonsController {
  constructor(private readonly service: CaseQuickPersons) {}

  @Get('cases/:id/quick-persons')
  @RequirePermission('casework.case.read', 'read')
  list(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() a: ActorContext) {
    return this.service.view(a, id);
  }

  @Post('cases/:id/quick-persons/:cardId/complete')
  @RequirePermission('casework.case.use', 'use')
  complete(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('cardId', ParseUUIDPipe) cardId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.service.complete(a, id, cardId, parseBody(AddBody, b), capabilitiesOf(p.permissions));
  }

  @Post('cases/:id/quick-persons/:cardId/request-removal')
  @RequirePermission('casework.case.use', 'use')
  requestRemoval(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('cardId', ParseUUIDPipe) cardId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const { reason } = parseBody(RemovalBody, b);
    return this.service.requestRemoval(a, id, cardId, reason, capabilitiesOf(p.permissions));
  }
}
