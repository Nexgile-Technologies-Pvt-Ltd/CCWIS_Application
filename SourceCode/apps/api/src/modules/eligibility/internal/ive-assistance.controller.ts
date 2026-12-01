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
import { assistanceDetermination } from '@ccwis/db';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { canOversee } from '../../../common/access-scope.js';
import { FormAnswers } from '../../../common/form-answers.js';
import { parseBody, parseIfMatch } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import {
  capabilitiesOf,
  RequirePermission,
  USER_DIRECTORY,
  type UserDirectory,
} from '../../authz/authz.api.js';
import { SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import {
  APPROVAL_QUEUE,
  type ApprovalQueue,
  DEFINITION_READER,
  type DefinitionReader,
} from '../../workflow/workflow.api.js';
import { ASSISTANCE_WORKFLOW } from '../eligibility.api.js';
import { IVE_APPROVE, IVE_ASSIGN, iveReadRefusal } from './ive-access.js';
import { type AssistanceRow, IveAssistanceEvaluator } from './ive-assistance-evaluator.js';
import { IveAcaSender } from './ive-aca-send.js';
import { IveAssistanceDisplay } from './ive-assistance-display.js';
import { IveAssistanceService } from './ive-assistance.service.js';
import { determinationChecks } from './ive-settings.js';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const drawn = z
  .string()
  .max(200_000)
  .regex(/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/);
const SendBody = z.object({
  program: z.enum(['adoption', 'guardianship']),
  caseId: z.string().uuid(),
  childPersonId: z.string().uuid(),
  aca: FormAnswers.optional(),
  signature: drawn.optional(),
  signedOn: day.optional(),
});
const SubmitBody = z.object({
  narrative: z.string().trim().min(10).max(8000),
  signature: drawn.optional(),
  signedOn: day.optional(),
});
const ReviewBody = z.object({
  decision: z.enum(['approve', 'reject']),
  comments: z.string().trim().max(8000).optional(),
  signature: drawn.optional(),
  signedOn: day.optional(),
});

/** Title IV-E adoption and guardianship assistance determinations (increment 171; FD 12, FD 13). */
@Controller('eligibility/assistance')
export class IveAssistanceController {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly service: IveAssistanceService,
    private readonly evaluator: IveAssistanceEvaluator,
    private readonly sender: IveAcaSender,
    private readonly display: IveAssistanceDisplay,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
  ) {}

  /** The case worker sends the Applicable Child Assessment or the guardianship request. */
  @Post()
  @RequirePermission('casework.case.use', 'use')
  send(@Body() b: unknown, @CurrentActor() a: ActorContext) {
    return this.sender.send(a, parseBody(SendBody, b));
  }

  /** Increment 183: what the case worker's send page shows (birth date, FFY age table, TPR, an earlier send). */
  @Get('aca-context')
  @RequirePermission('casework.case.use', 'use')
  acaContext(
    @Query('caseId') caseId: unknown,
    @Query('childPersonId') childPersonId: unknown,
    @CurrentActor() a: ActorContext,
  ) {
    const q = parseBody(z.object({ caseId: z.string().uuid(), childPersonId: z.string().uuid() }), {
      caseId,
      childPersonId,
    });
    return this.sender.context(a, q.caseId, q.childPersonId);
  }

  /** The IV-E dashboards' Adoption Applicability, Adoption and Guardianship lists (FD 12 img5). */
  @Get()
  @RequirePermission('eligibility.ive.read', 'read')
  list(
    @Query('program') program: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const caps = capabilitiesOf(p.permissions);
    const prog = parseBody(z.enum(['adoption', 'guardianship']).optional(), program);
    return this.uow.run(a, async (tx) => {
      const rows = await tx.db
        .select()
        .from(assistanceDetermination)
        .where(prog ? eq(assistanceDetermination.program, prog) : undefined)
        .orderBy(desc(assistanceDetermination.createdAt))
        .limit(200);
      const facts = await this.cases.readFacts(tx, [...new Set(rows.map((r) => r.caseId))]);
      const visible = rows.filter((r) => {
        const ctx = facts.get(r.caseId);
        return !ctx || iveReadRefusal(ctx, r, a, caps) === null;
      });
      return this.rows(tx, visible, p.agencyName);
    });
  }

  @Get(':id')
  @RequirePermission('eligibility.ive.read', 'read')
  view(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const caps = capabilitiesOf(p.permissions);
    return this.uow.run(a, async (tx) => {
      const row = await this.service.load(tx, id);
      const ctx = (await this.cases.readFacts(tx, [row.caseId])).get(row.caseId);
      const refusal = ctx ? iveReadRefusal(ctx, row, a, caps) : null;
      if (refusal) throw new ForbiddenError(refusal);
      const [summary] = await this.rows(tx, [row], p.agencyName);
      const identity = await this.display.identity(tx, row, p.agencyName);
      const definition = await this.defs.workflowAt(tx, ASSISTANCE_WORKFLOW, row.workflowVersion);
      const pending = row.status === 'submitted' ? await this.approvals.pendingFor(tx, id) : null;
      const answers = (rid: string | null) =>
        rid ? this.responses.get(tx, rid).then((r) => r.answers) : null;
      const aca = row.kind === 'aca' ? row : await this.evaluator.approvedAca(tx, row);
      return {
        ...summary,
        version: row.version,
        statusLabel: definition.states.find((x) => x.key === row.status)?.label ?? row.status,
        formKey: this.service.formKey(row),
        inherited: row.kind === 'initial' ? await this.evaluator.inherited(tx, row) : {},
        aca: aca ? await answers(aca.acaResponseId) : null,
        acaStatus: aca && aca.status === 'approved' ? aca.outcome : null,
        worksheet: await answers(row.worksheetResponseId),
        components: row.components ?? [],
        ruleRefs: row.ruleRefs ?? [],
        outcomeBasis: row.outcomeBasis ?? null,
        determinedAt: row.determinedAt?.toISOString() ?? null,
        narrative: row.narrative,
        decisionNote: row.decisionNote,
        caseworkerSignedOn: row.caseworkerSignedOn,
        // Increment 183 (IVE-AA-4, 10, 13, 24, 25, 31, 32; GAP-3).
        identity,
        ...(await this.display.caseworkers(tx, aca ?? row)),
        sectionB4:
          row.program === 'adoption' && row.kind === 'initial' ? await this.display.sectionB4(tx, row) : null,
        sectionC:
          row.program === 'adoption' && row.kind === 'initial'
            ? this.display.sectionC(aca, identity.decreeOn)
            : null,
        extendedDetails: row.kind === 'redetermination' ? await this.display.extendedDetails(tx, row) : null,
        specialistSignature: row.specialistSignature,
        specialistSignedOn: row.specialistSignedOn,
        supervisorSignature: row.supervisorSignature,
        supervisorSignedOn: row.supervisorSignedOn,
        checks: determinationChecks(row),
        isSpecialist: row.specialistId === a.userId,
        canAssign:
          canOversee(a, caps, [IVE_ASSIGN], ctx?.orgUnitId) &&
          ['to-be-assigned', 'in-progress', 'returned'].includes(row.status),
        canReview:
          !!pending && pending.submittedBy !== a.userId && canOversee(a, caps, [IVE_APPROVE], ctx?.orgUnitId),
      };
    });
  }

  @Post(':id/transitions/assign')
  @RequirePermission('eligibility.ive.assign', 'use')
  assign(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const { specialistId } = parseBody(z.object({ specialistId: z.string().uuid() }), b);
    return this.service.assign(a, id, specialistId, capabilitiesOf(p.permissions));
  }

  @Put(':id/worksheet')
  @RequirePermission('eligibility.ive.use', 'use')
  worksheet(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
    @Headers('if-match') ifMatch?: string,
  ) {
    const { answers } = parseBody(z.object({ answers: FormAnswers }), b);
    return this.service.saveWorksheet(a, id, answers, capabilitiesOf(p.permissions), parseIfMatch(ifMatch));
  }

  @Post(':id/determine')
  @RequirePermission('eligibility.ive.use', 'use')
  determine(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.service.determine(a, id, capabilitiesOf(p.permissions));
  }

  @Post(':id/transitions/submit')
  @RequirePermission('eligibility.ive.use', 'use')
  submit(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const { narrative, signature, signedOn } = parseBody(SubmitBody, b);
    return this.service.submit(a, id, narrative, capabilitiesOf(p.permissions), { signature, signedOn });
  }

  @Post(':id/review')
  @RequirePermission('eligibility.ive.approve', 'use')
  review(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.service.review(a, id, parseBody(ReviewBody, b), capabilitiesOf(p.permissions));
  }

  private async rows(tx: Tx, rows: AssistanceRow[], agency: string) {
    const people = await this.persons.summaries(tx, [...new Set(rows.map((r) => r.childPersonId))]);
    const names = await this.users.names(
      tx,
      rows.flatMap((r) => [r.specialistId ?? '']),
    );
    const cases = await this.cases.readFacts(tx, [...new Set(rows.map((r) => r.caseId))]);
    const places = await this.display.jurisdictions(
      tx,
      [...cases.values()].map((c) => c.orgUnitId),
    );
    // FD 12 img5 "Subsidy Start Date": the adoption worksheet's Start Date Of Adoption Assistance.
    const starts = new Map<string, string | null>();
    for (const r of rows)
      if (r.worksheetResponseId && r.program === 'adoption' && r.kind === 'initial') {
        const v = (await this.responses.get(tx, r.worksheetResponseId)).answers['assistanceStartOn'];
        starts.set(r.id, typeof v === 'string' ? v : null);
      }
    return rows.map((r) => {
      const orgUnitId = cases.get(r.caseId)?.orgUnitId;
      const child = people.find((x) => x.id === r.childPersonId);
      return {
        id: r.id,
        caseId: r.caseId,
        caseNumber: cases.get(r.caseId)?.caseNumber ?? '',
        program: r.program,
        kind: r.kind,
        periodNo: r.periodNo,
        periodStart: r.periodStart,
        periodEnd: r.periodEnd,
        status: r.status,
        outcome: r.outcome,
        child: child
          ? {
              id: child.id,
              name: `${child.givenName} ${child.familyName}`,
              personNumber: child.personNumber,
              birthDate: child.birthDate,
              givenName: child.givenName,
              familyName: child.familyName,
              county: child.county,
            }
          : null,
        agency,
        jurisdiction: orgUnitId ? (places.get(orgUnitId) ?? null) : null,
        subsidyStartOn: starts.get(r.id) ?? null,
        specialist: r.specialistId ? { id: r.specialistId, name: names[r.specialistId] ?? '' } : null,
        createdAt: r.createdAt.toISOString(),
      };
    });
  }
}
