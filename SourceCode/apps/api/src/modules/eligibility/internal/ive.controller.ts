import {
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ForbiddenError } from '@ccwis/contracts';
import { iveDetermination } from '@ccwis/db';
import { desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { canOversee } from '../../../common/access-scope.js';
import { parseIfMatch, parseBody } from '../../../common/zod-body.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { COURT_READER, type CourtReader } from '../../court/court.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import {
  APPROVAL_QUEUE,
  type ApprovalQueue,
  DEFINITION_READER,
  type DefinitionReader,
  TIMERS,
  type Timers,
} from '../../workflow/workflow.api.js';
import { FormAnswers } from '../../../common/form-answers.js';
import { IVE_REDETERMINATION_FORM, IVE_WORKFLOW, IVE_WORKSHEET_FORM } from '../eligibility.api.js';
import { IVE_APPROVE, IVE_ASSIGN, iveReadRefusal } from './ive-access.js';
import { IveInherited } from './ive-inherited.js';
import { inheritedView, periodsOf } from './ive-view.js';
import { IveService } from './ive.service.js';
import { IveRows, matches } from './ive-rows.js';

const AssignBody = z.object({ specialistId: z.string().uuid() });
const term = z.string().trim().max(100).optional();
const ListQuery = z.object({
  scope: z.enum(['mine', 'to-be-assigned', 'all']).default('mine'),
  clientId: term,
  first: term,
  last: term,
  removedOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  status: z
    .string()
    .regex(/^[a-z][a-z-]*$/)
    .optional(),
  county: term,
});
// Increment 170: grid answers (deprivation per parent, specified relatives).
const WorksheetBody = z.object({ answers: FormAnswers });
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const drawn = z
  .string()
  .max(200_000)
  .regex(/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/);
const SubmitBody = z.object({
  narrative: z.string().trim().min(10).max(8000),
  signature: drawn.optional(),
  signedOn: day.optional(),
});
/** Increment 170: the IV-E supervisor's review (FD 11 img15, img27). */
const ReviewBody = z.object({
  decision: z.enum(['approve', 'reject']),
  comments: z.string().trim().max(8000).optional(),
  signature: drawn.optional(),
  signedOn: day.optional(),
});

/** Title IV-E foster care determinations (increment 13), explicit commands (§6.8). */
/** Increment 78 (Q13-2, Q15-2): the agreement date and the extended foster care condition. */
const FactsBody = z.object({
  vpaSignedOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  extensionCondition: z
    .string()
    .regex(/^[a-z][a-z0-9-]*$/)
    .nullable()
    .optional(),
});

@Controller('eligibility')
export class IveController {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly ive: IveService,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(COURT_READER) private readonly court: CourtReader,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(TIMERS) private readonly timers: Timers,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    private readonly inherited: IveInherited,
    private readonly list_: IveRows,
  ) {}

  /** The IV-E supervisor sees every determination; a specialist sees the ones assigned to them. */
  @Get('determinations')
  @RequirePermission('eligibility.ive.read', 'read')
  list(
    @Query() query: Record<string, unknown>,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const caps = capabilitiesOf(p.permissions);
    // Increment 188 (IVE-FC-4): the dashboard search fields.
    const { scope: s, ...search } = parseBody(ListQuery, query);
    return this.uow.run(a, async (tx) => {
      const oversight = caps.includes('eligibility.ive.assign');
      if (s !== 'mine' && !oversight)
        throw new ForbiddenError('Only the IV-E supervisor sees every determination.');
      const rows = await tx.db
        .select()
        .from(iveDetermination)
        .where(
          s === 'mine'
            ? eq(iveDetermination.specialistId, a.userId)
            : s === 'to-be-assigned'
              ? eq(iveDetermination.status, 'to-be-assigned')
              : inArray(iveDetermination.status, [
                  'to-be-assigned',
                  'in-progress',
                  'submitted',
                  'returned',
                  'approved',
                  'ended',
                ]),
        )
        .orderBy(desc(iveDetermination.createdAt))
        .limit(200);
      // Increment 139: sealed and restricted cases drop out; the supervisor's lists keep the cases
      // in the scope of their assign / approve.
      const facts = await this.cases.readFacts(tx, [...new Set(rows.map((r) => r.caseId))]);
      const listed = await this.list_.rows(
        tx,
        rows.filter((r) => {
          const ctx = facts.get(r.caseId);
          return !ctx || iveReadRefusal(ctx, r, a, caps) === null;
        }),
        p.agencyName,
      );
      return listed.filter((r) => matches(r, search));
    });
  }

  @Get('determinations/:id')
  @RequirePermission('eligibility.ive.read', 'read')
  view(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const caps = capabilitiesOf(p.permissions);
    return this.uow.run(a, async (tx) => {
      const row = await this.ive.load(tx, id);
      // Increment 139: the shared case rule with the specialist in the worker's place, and the
      // supervisor's assign / approve limited to the case's unit in their data scope.
      const ctx = (await this.cases.readFacts(tx, [row.caseId])).get(row.caseId);
      const refusal = ctx ? iveReadRefusal(ctx, row, a, caps) : null;
      if (refusal) throw new ForbiddenError(refusal);
      const facts = await this.cases.removalFacts(tx, row.removalEpisodeId);
      const [summary] = await this.list_.rows(tx, [row], p.agencyName);
      const definition = await this.defs.workflowAt(tx, IVE_WORKFLOW, row.workflowVersion);
      const pending = row.status === 'submitted' ? await this.approvals.pendingFor(tx, id) : null;
      return {
        // Increment 170: the CJAMS steps' inherited facts, the review periods, the signatures.
        formKey: row.periodNo > 0 ? IVE_REDETERMINATION_FORM : IVE_WORKSHEET_FORM,
        inherited: inheritedView(await this.inherited.gather(tx, row), row),
        periods: await periodsOf(tx, row),
        outcomeBasis: row.outcomeBasis ?? null,
        // Increment 188 (IVE-FC-33): the claimability of each month of the first period.
        claimMonths: row.claimMonths ?? null,
        specialistSignature: row.specialistSignature,
        specialistSignedOn: row.specialistSignedOn,
        supervisorSignature: row.supervisorSignature,
        supervisorSignedOn: row.supervisorSignedOn,
        canReview:
          !!pending && pending.submittedBy !== a.userId && canOversee(a, caps, [IVE_APPROVE], ctx?.orgUnitId),
        ...summary,
        version: row.version,
        statusLabel: definition.states.find((x) => x.key === row.status)?.label ?? row.status,
        removal: {
          removedAt: facts.removedAt.toISOString(),
          manner: facts.manner,
          status: facts.status,
          currentPlacement: facts.currentPlacement
            ? { ...facts.currentPlacement, startAt: facts.currentPlacement.startAt.toISOString() }
            : null,
        },
        orders: await this.court.ordersForChild(tx, row.caseId, row.childPersonId),
        worksheet: row.worksheetResponseId
          ? (await this.responses.get(tx, row.worksheetResponseId)).answers
          : null,
        components: row.components ?? [],
        ruleRefs: row.ruleRefs ?? [],
        // Increment 160: the removal home's household and its deemed income with the trace.
        household: row.household ?? null,
        deemedIncome: row.deemedIncome ?? null,
        determinedAt: row.determinedAt?.toISOString() ?? null,
        narrative: row.narrative,
        decisionNote: row.decisionNote,
        // Increment 78: recorded facts and the agency settings that ask for them.
        vpaSignedOn: row.vpaSignedOn,
        extensionCondition: row.extensionCondition,
        voluntaryFrom: String(
          (await this.defs.decide(tx, 'ive.settings', { setting: 'voluntary-from' })).outputs[0]?.['value'] ??
            'removal',
        ),
        extensionAge: Number(
          (await this.defs.decide(tx, 'ive.settings', { setting: 'extension-age' })).outputs[0]?.['value'] ??
            18,
        ),
        checks: this.ive.checks(row),
        isSpecialist: row.specialistId === a.userId,
        canAssign:
          canOversee(a, caps, [IVE_ASSIGN], ctx?.orgUnitId) &&
          ['to-be-assigned', 'in-progress', 'returned'].includes(row.status),
        timers: (await this.timers.open(tx, id)).map((t) => ({
          ...t,
          dueAt: t.dueAt.toISOString(),
          overdue: t.dueAt < tx.now,
        })),
      };
    });
  }

  @Post('determinations/:id/transitions/assign')
  @RequirePermission('eligibility.ive.assign', 'use')
  assign(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.ive.assign(a, id, parseBody(AssignBody, b).specialistId, capabilitiesOf(p.permissions));
  }

  @Put('determinations/:id/worksheet')
  @RequirePermission('eligibility.ive.use', 'use')
  worksheet(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
    @Headers('if-match') ifMatch?: string,
  ) {
    const { answers } = parseBody(WorksheetBody, b);
    return this.ive.saveWorksheet(a, id, answers, capabilitiesOf(p.permissions), parseIfMatch(ifMatch));
  }

  @Put('determinations/:id/facts')
  @RequirePermission('eligibility.ive.use', 'use')
  facts(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
    @Headers('if-match') ifMatch?: string,
  ) {
    const facts = parseBody(FactsBody, b);
    return this.ive.saveFacts(a, id, facts, capabilitiesOf(p.permissions), parseIfMatch(ifMatch));
  }

  @Post('determinations/:id/determine')
  @RequirePermission('eligibility.ive.use', 'use')
  determine(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.ive.determine(a, id, capabilitiesOf(p.permissions));
  }

  @Post('determinations/:id/transitions/submit')
  @RequirePermission('eligibility.ive.use', 'use')
  submit(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const { narrative, signature, signedOn } = parseBody(SubmitBody, b);
    return this.ive.submit(a, id, narrative, capabilitiesOf(p.permissions), { signature, signedOn });
  }

  /** Increment 170: the IV-E supervisor signs and approves, or rejects, on the determination. */
  @Post('determinations/:id/review')
  @RequirePermission('eligibility.ive.approve', 'use')
  review(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.ive.review(a, id, parseBody(ReviewBody, b), capabilitiesOf(p.permissions));
  }

  /** Increment 170: lists the review periods up to the current one (FD 11 img38). */
  @Post('determinations/:id/periods')
  @RequirePermission('eligibility.ive.read', 'read')
  syncPeriods(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const caps = capabilitiesOf(p.permissions);
    return this.uow.run(a, async (tx) => {
      const row = await this.ive.load(tx, id);
      const ctx = (await this.cases.readFacts(tx, [row.caseId])).get(row.caseId);
      const mine = row.specialistId === a.userId && caps.includes('eligibility.ive.use');
      if (!mine && !canOversee(a, caps, [IVE_ASSIGN, IVE_APPROVE], ctx?.orgUnitId))
        throw new ForbiddenError('Only the IV-E specialist or supervisor updates the review periods.');
      return { added: await this.ive.periods.sync(tx, row.removalEpisodeId, row.type) };
    });
  }
}
