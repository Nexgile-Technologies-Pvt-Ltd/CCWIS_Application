import { InvalidTransitionError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { removalEpisode, servicePlan } from '@ccwis/db';
import {
  Body,
  Controller,
  Get,
  Header,
  Inject,
  Injectable,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { confidentiality } from '../../../common/assessment-pdf/assessment-pdf-source.js';
import { pdfFile } from '../../../common/assessment-pdf/pdf-file.js';
import { isoDateIn } from '../../../common/assessment-pdf/pdf-format.js';
import { parseBody } from '../../../common/zod-body.js';
import { historyOf } from '../../../infrastructure/history.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import {
  capabilitiesOf,
  RequirePermission,
  USER_DIRECTORY,
  type UserDirectory,
} from '../../authz/authz.api.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { INTAKE_READER, type IntakeReader } from '../../intake/intake.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import {
  CurrentActor,
  CurrentPrincipal,
  type Principal,
  TENANT_CALENDAR,
  type TenantCalendar,
} from '../../platform/platform.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { readableCase } from './case-read-gate.js';
import {
  assertFamilyWorker,
  caseConfig,
  items,
  loadCase,
  loadPlan,
  members,
  plans,
  SEALED_READ,
  type ServiceCaseRow,
  type ServicePlanRow,
} from './casework.store.js';
import { InvestigationLink } from './investigation-link.js';
import { planSignaturesOf } from './plan-signatures.js';
import { candidaciesOf, copyPlan } from './service-plan-rules.js';
import { type PlanDocumentType, renderPlanDocument } from './service-plan-pdf.js';
import {
  isClosedPlan,
  mayDeletePlan,
  planHistory,
  seriesKey,
  versionsOfSeries,
} from './service-plans-facts.js';
import { ServicePlansView } from './service-plans.view.js';

const IN_CARE = ['in-care', 'exit-requested'];

/** The Person ID shown on screen (increment 214, Q8: the sequence number). */
const personIdOf = (p: { personNumberSeq?: number; personNumber: string } | undefined) =>
  p ? (p.personNumberSeq ?? p.personNumber) : '';

/**
 * Increment 236 (out-of-home spec part B, B12; part A OOH-38, OOH-40): the plans grid's SELECT PLAN
 * (one plan's block and versions), the plan card's Delete, Import Close Plan and History, and the
 * versions grid's documents (Print: the In-Home or Out-of-Home service plan). Reads use the case
 * page's own gate (`readableCase`); changes need the family worker of the open case.
 */
@Injectable()
export class ServicePlansService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly view: ServicePlansView,
    private readonly investigations: InvestigationLink,
    @Inject(INTAKE_READER) private readonly intake: IntakeReader,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
  ) {}

  /** SELECT PLAN: the chosen plan's latest version (as the case view's `plan`) and its versions. */
  planView(actor: ActorContext, planId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const { row, all, series } = await this.readable(tx, actor, planId, caps);
      const names = await this.users.names(tx, [
        ...series.flatMap((v) => [v.submittedBy ?? '', v.decidedBy ?? '']),
      ]);
      const people = await this.persons.summaries(
        tx,
        (await members(tx, row.id, caps.includes(SEALED_READ))).map((m) => m.personId),
      );
      return {
        plan: await this.view.block(tx, row, series[0]!, all, names, actor, caps, people),
        planVersions: await this.view.versionsGrid(tx, row, series, names, actor, caps),
      };
    });
  }

  /** The plan card's History: what happened to the plan's versions, newest first. */
  history(actor: ActorContext, planId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const { row, series } = await this.readable(tx, actor, planId, caps);
      const entries = await historyOf(tx, [row.id]);
      const names = await this.users.names(
        tx,
        entries.map((e) => e.actorId),
      );
      return planHistory(entries, series, names);
    });
  }

  /** The plan card's Delete: every version of a plan that never went to the supervisor. */
  removePlan(actor: ActorContext, planId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const { plan, series } = await this.workable(tx, actor, planId, caps);
      if (!mayDeletePlan(series))
        throw new InvalidTransitionError(
          'This plan has a version sent to the supervisor or approved, so it is kept. Create a new version instead.',
        );
      for (const v of series)
        await tx.db
          .update(servicePlan)
          .set({ deletedAt: tx.now, version: v.version + 1, updatedBy: actor.userId, updatedAt: tx.now })
          .where(and(eq(servicePlan.id, v.id), eq(servicePlan.version, v.version)));
      await tx.audit({
        action: 'casework.plan-deleted',
        entityType: SERVICE_CASE_RECORD,
        entityId: plan.caseId,
        after: { planId: plan.id, seriesId: seriesKey(plan), versions: series.length },
      });
      return { id: plan.id };
    });
  }

  /**
   * Import (closed plan): the goals, objectives and actions of a closed plan of the case (its end
   * date reached and its latest version approved) are added to this plan's draft or rejected version.
   * Close Plan itself is in service-plan-close.ts (demo validation video 3).
   */
  importClosed(actor: ActorContext, planId: string, fromPlanId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const { plan, all } = await this.workable(tx, actor, planId, caps);
      if (plan.status !== 'draft' && plan.status !== 'returned')
        throw new InvalidTransitionError('This plan version is not open for changes.');
      const source = all.find((v) => v.id === fromPlanId);
      if (!source) throw new NotFoundError('Service plan not found');
      const sourceSeries = versionsOfSeries(all, seriesKey(source));
      if (seriesKey(source) === seriesKey(plan) || !isClosedPlan(sourceSeries, await this.calendar.today(tx)))
        throw new ValidationError(
          'Choose a closed plan of this case: its end date has passed and it was approved.',
          [{ field: 'fromPlanId', code: 'NOT_CLOSED', message: 'Choose a closed plan of this case.' }],
        );
      const approved = sourceSeries.find((v) => v.status === 'approved')!;
      const copied = await copyPlan(tx, approved.id, plan.id, {
        candidacy: false,
        sortFrom: (await items(tx, plan.id)).length,
      });
      await tx.audit({
        action: 'casework.plan-imported',
        entityType: SERVICE_CASE_RECORD,
        entityId: plan.caseId,
        after: { planId: plan.id, fromPlanId: approved.id, items: copied },
      });
      return { id: plan.id, items: copied };
    });
  }

  /** Print: the In-Home or Out-of-Home service plan document of one version (audited). */
  document(actor: ActorContext, planId: string, type: PlanDocumentType, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const { row, plan } = await this.readable(tx, actor, planId, caps);
      if (!(await this.view.documents(tx, row.id)).includes(type))
        throw new ValidationError('This case does not offer that document.', [
          { field: 'type', code: 'NOT_OFFERED', message: 'This case does not offer that document.' },
        ]);
      const timeZone = await this.calendar.timeZone(tx);
      const bytes = await renderPlanDocument(await this.documentInput(tx, row, plan, type, caps, timeZone));
      await tx.audit({
        action: 'casework.plan-document-downloaded',
        entityType: SERVICE_CASE_RECORD,
        entityId: row.id,
        after: {
          planId: plan.id,
          versionNo: plan.versionNo,
          type,
          restricted: plan.restricted,
          format: 'pdf',
        },
      });
      const safe = row.caseNumber.replace(/[^A-Za-z0-9._-]+/g, '-');
      return {
        bytes,
        filename: `${type}-service-plan-${safe}-v${plan.versionNo}-${isoDateIn(tx.now, timeZone)}.pdf`,
      };
    });
  }

  private async documentInput(
    tx: Tx,
    row: ServiceCaseRow,
    plan: ServicePlanRow,
    type: PlanDocumentType,
    caps: readonly string[],
    timeZone: string,
  ) {
    const people = await this.persons.summaries(
      tx,
      (await members(tx, row.id, caps.includes(SEALED_READ))).map((m) => m.personId),
    );
    const who = (id: string | null | undefined) => {
      const p = people.find((x) => x.id === id);
      return p ? `${p.givenName} ${p.familyName}` : '';
    };
    const label = async (table: string, key: string | null | undefined) =>
      key ? ((await this.codes.labelOf(tx, table, key)) ?? key) : '';
    const labels = async (table: string, keys: readonly string[]) =>
      (await Promise.all(keys.map((k) => label(table, k)))).join(', ');
    const names = await this.users.names(tx, [row.familyWorkerId ?? '', plan.decidedBy ?? '']);
    const list = await items(tx, plan.id);
    const config = await caseConfig(tx, this.defs, row.caseType);
    const status = (await this.defs.workflowAt(tx, config.planWorkflow, plan.workflowVersion)).states.find(
      (s) => s.key === plan.status,
    )?.label;
    const inCare =
      type === 'out-of-home'
        ? await tx.db
            .select()
            .from(removalEpisode)
            .where(and(eq(removalEpisode.caseId, row.id), inArray(removalEpisode.status, IN_CARE)))
        : [];
    return {
      type,
      caseNumber: row.caseNumber,
      planName: plan.name,
      versionNo: plan.versionNo,
      createdAt: plan.createdAt.toISOString(),
      startOn: plan.startOn,
      endOn: plan.endOn,
      statusLabel: status ?? plan.status,
      approvedAt: plan.status === 'approved' ? (plan.decidedAt?.toISOString() ?? null) : null,
      approvedBy: plan.status === 'approved' && plan.decidedBy ? (names[plan.decidedBy] ?? null) : null,
      worker: row.familyWorkerId ? (names[row.familyWorkerId] ?? null) : null,
      restricted: plan.restricted,
      beneficiaries: plan.beneficiaryPersonIds.map(who).filter(Boolean).join(', '),
      items: await Promise.all(
        list.map(async (i) => ({
          id: i.id,
          parentId: i.parentId,
          kind: i.kind,
          text: i.text,
          status: await label('plan-item-status', i.status),
          needs: await labels('need', i.relatedNeeds),
          strengths: await labels('strength', i.relatedStrengths),
          beneficiaries: i.beneficiaryPersonIds.map(who).filter(Boolean).join(', '),
          responsible: [who(i.responsiblePersonId), i.responsible ?? ''].filter(Boolean).join(', '),
          startOn: i.startOn,
          endOn: i.endOn,
          comments: i.comments,
        })),
      ),
      candidacies: await Promise.all(
        (await candidaciesOf(tx, plan.id)).map(async (c) => [
          String(personIdOf(people.find((p) => p.id === c.childPersonId))),
          who(c.childPersonId),
          c.candidate ? 'Yes' : 'No',
          await labels('candidacy-criterion', c.criteria),
          c.ebpReferral ? 'Yes' : 'No',
          await label('ebp-reason', c.ebpReason),
        ]),
      ),
      childrenInCare: inCare.map((r) => [who(r.childPersonId), isoDateIn(r.removedAt, timeZone)]),
      signatures: await Promise.all(
        (await planSignaturesOf(tx, plan.id)).map(async (s) => [
          s.name,
          await label('plan-signer-type', s.signerType),
          await label('signature-method', s.method),
          s.signedOn,
        ]),
      ),
      timeZone,
      generatedAt: tx.now,
      confidentiality: await confidentiality(tx, this.defs),
    };
  }

  /** The version, its case (the case page's gate) and its plan's versions, newest first. */
  private async readable(tx: Tx, actor: ActorContext, planId: string, caps: readonly string[]) {
    const plan = await loadPlan(tx, planId);
    const gate = { investigations: this.investigations, intake: this.intake };
    const row = await readableCase(tx, gate, actor, plan.caseId, caps);
    const all = await plans(tx, row.id);
    return { row, plan, all, series: versionsOfSeries(all, seriesKey(plan)) };
  }

  /** As `readable`, for the family worker of the case (changes). */
  private async workable(tx: Tx, actor: ActorContext, planId: string, caps: readonly string[]) {
    const plan = await loadPlan(tx, planId);
    const row = await loadCase(tx, plan.caseId);
    assertFamilyWorker(row, actor.userId, caps);
    const all = await plans(tx, row.id);
    return { row, plan, all, series: versionsOfSeries(all, seriesKey(plan)) };
  }
}

const ImportBody = z.object({ fromPlanId: z.string().uuid() }).strict();
const DocumentType = z.enum(['in-home', 'out-of-home']);

/** Increment 236 (B12): the plans grid, the plan card and the versions grid's documents. */
@Controller('casework')
export class ServicePlansController {
  constructor(private readonly plans: ServicePlansService) {}

  @Get('plans/:planId/view')
  @RequirePermission('casework.case.read', 'read')
  planView(
    @Param('planId', ParseUUIDPipe) planId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.plans.planView(a, planId, capabilitiesOf(p.permissions));
  }

  @Get('plans/:planId/history')
  @RequirePermission('casework.case.read', 'read')
  history(
    @Param('planId', ParseUUIDPipe) planId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.plans.history(a, planId, capabilitiesOf(p.permissions));
  }

  @Post('plans/:planId/delete-plan')
  @RequirePermission('casework.case.use', 'use')
  removePlan(
    @Param('planId', ParseUUIDPipe) planId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.plans.removePlan(a, planId, capabilitiesOf(p.permissions));
  }

  @Post('plans/:planId/import')
  @RequirePermission('casework.case.use', 'use')
  importClosed(
    @Param('planId', ParseUUIDPipe) planId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.plans.importClosed(
      a,
      planId,
      parseBody(ImportBody, b).fromPlanId,
      capabilitiesOf(p.permissions),
    );
  }

  @Get('plans/:planId/documents/:type')
  @Header('Cache-Control', 'no-store')
  @RequirePermission('casework.case.read', 'read')
  async document(
    @Param('planId', ParseUUIDPipe) planId: string,
    @Param('type') type: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return pdfFile(
      await this.plans.document(a, planId, parseBody(DocumentType, type), capabilitiesOf(p.permissions)),
    );
  }
}
