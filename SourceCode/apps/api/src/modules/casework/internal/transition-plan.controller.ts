import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import type { FormResponse } from '@ccwis/engine-forms';
import { z } from 'zod';
import { parseBody, parseIfMatch } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import {
  capabilitiesOf,
  RequirePermission,
  USER_DIRECTORY,
  type UserDirectory,
} from '../../authz/authz.api.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import {
  CurrentActor,
  CurrentPrincipal,
  type Principal,
  TENANT_CALENDAR,
  type TenantCalendar,
} from '../../platform/platform.api.js';
import {
  APPROVAL_QUEUE,
  type ApprovalQueue,
  DEFINITION_READER,
  type DefinitionReader,
} from '../../workflow/workflow.api.js';
import { assertCanRead, loadCase, members } from './casework.store.js';
import { dayIn } from './ooh-fact-port.js';
import { mayDecide } from './permanency-plan-facts.js';
import { TransitionPlanApprovals } from './transition-plan-approvals.js';
import {
  TRANSITION_PLAN_FORM,
  type TransitionPlanSnapshot,
  TransitionPlanSnapshots,
} from './transition-plan-snapshot.js';
import { forViewer } from './transition-plan-sources.js';
import { TransitionPlanService } from './transition-plan.service.js';
import {
  doneSections,
  documentsOf,
  EDITABLE,
  IN_PROGRESS,
  planVersions,
  sectionsOf,
  TRANSITION_PLAN_WORKFLOW,
  type TransitionPlanActor,
  type TransitionPlanRow,
} from './transition-plan.store.js';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const CreateBody = z.object({
  youthPersonId: z.string().uuid(),
  rangeType: z.enum(['period', 'date']),
  timeFrame: z.string().trim().min(1).max(64).optional(),
  startOn: z.string().regex(DAY).optional(),
  endOn: z.string().regex(DAY).optional(),
});
const cell = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const SectionBody = z.object({
  answers: z.record(z.union([cell, z.array(z.string()), z.array(z.record(cell))])),
});
const DocumentBody = z.object({
  documentId: z.string().uuid(),
  title: z.string().trim().min(1).max(200),
  subcategory: z.string().trim().min(1).max(64),
});
const SubmitBody = z.object({ supervisorId: z.string().uuid().optional() });

/** Every permission the viewer holds at any level (a source's read permission is a read grant). */
const held = (p: Principal) => new Set([...(p.permissions ?? new Map()).keys()]);
const who = (a: ActorContext, p: Principal): TransitionPlanActor => ({
  actor: a,
  caps: capabilitiesOf(p.permissions),
  permissions: held(p),
});

/**
 * Increment 240 (OOH-47, OOH-48, OOH-49; B14): the youth transition plan under the service case's
 * Services tab, "My Youth Transition Plan & Meeting Summary". The supervisor decides through the
 * approvals queue (`POST work/approvals/:id/decide`); the view names the pending approval when the
 * signed-in supervisor may decide it.
 */
@Controller('casework')
export class TransitionPlanController {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly plans: TransitionPlanService,
    private readonly approvalsOfPlans: TransitionPlanApprovals,
    private readonly snapshots: TransitionPlanSnapshots,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
  ) {}

  @Get('cases/:id/transition-plans')
  @RequirePermission('casework.case.read', 'read')
  view(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const viewer = who(a, p);
    return this.uow.run(a, async (tx) => {
      await assertCanRead(tx, await loadCase(tx, id), a, viewer.caps);
      const minAge = await this.plans.minAge(tx);
      const ids = (await members(tx, id)).filter((m) => m.roles.includes('child')).map((m) => m.personId);
      const people = new Map((await this.persons.summaries(tx, ids)).map((x) => [x.id, x]));
      const youths: {
        personId: string;
        name: string;
        age: number | null;
        eligible: boolean;
        removalOn: string | null;
      }[] = [];
      for (const personId of ids) {
        const person = people.get(personId);
        const age = await this.plans.ageOf(tx, personId);
        youths.push({
          personId,
          name: person ? `${person.givenName} ${person.familyName}` : 'Unknown person',
          age,
          eligible: age !== null && age >= minAge,
          removalOn: await this.plans.removalOn(tx, id, personId),
        });
      }
      const rows = await this.snapshots.rows(tx);
      const versions = await planVersions(tx, id);
      return {
        today: await this.calendar.today(tx),
        minAge,
        rangeTypes: await this.options(tx, 'ytp-range-type'),
        timeFrames: await this.plans.timeFrames(tx),
        subcategories: await this.options(tx, 'ytp-document-subcategory'),
        menu: await this.snapshots.menu(tx),
        form: (await this.defs.form(tx, TRANSITION_PLAN_FORM)).definition,
        automatic: Object.fromEntries(
          Object.entries(rows).map(([k, list]) => [
            k,
            list.map((r) => ({ field: r.field, sourceLabel: r.sourceLabel })),
          ]),
        ),
        youths,
        versions: await Promise.all(versions.map((v) => this.version(tx, v, viewer, youths, versions))),
      };
    });
  }

  /** "+Youth Transition Plan": the Version Generation Filters (Period Range / Date Range). */
  @Post('cases/:id/transition-plans')
  @RequirePermission('casework.case.use', 'use')
  create(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.plans.create(who(a, p), id, parseBody(CreateBody, b));
  }

  /** One page's Save (If-Match). */
  @Put('transition-plans/:planId/sections/:section')
  @RequirePermission('casework.case.use', 'use')
  saveSection(
    @Param('planId', ParseUUIDPipe) planId: string,
    @Param('section') section: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const answers = parseBody(SectionBody, b).answers as FormResponse;
    return this.plans.saveSection(who(a, p), planId, section, answers, parseIfMatch(ifMatch));
  }

  /** The YTP MEETING upload grid: attach a case document uploaded through the documents module. */
  @Post('transition-plans/:planId/documents')
  @RequirePermission('casework.case.use', 'use')
  attach(
    @Param('planId', ParseUUIDPipe) planId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.plans.attachDocument(who(a, p), planId, parseBody(DocumentBody, b));
  }

  /** The upload grid's ACTION: take the document off the plan (the document stays on the case). */
  @Delete('transition-plans/:planId/documents/:documentId')
  @RequirePermission('casework.case.use', 'use')
  detach(
    @Param('planId', ParseUUIDPipe) planId: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.plans.detachDocument(who(a, p), planId, documentId);
  }

  /** Send For Approval: to the chosen supervisor. */
  @Post('transition-plans/:planId/transitions/submit')
  @RequirePermission('casework.case.use', 'use')
  submit(
    @Param('planId', ParseUUIDPipe) planId: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.approvalsOfPlans.submit(who(a, p), planId, parseBody(SubmitBody, b ?? {}).supervisorId);
  }

  /** Copy Version: a new Draft from this version. */
  @Post('transition-plans/:planId/copy')
  @RequirePermission('casework.case.use', 'use')
  copy(
    @Param('planId', ParseUUIDPipe) planId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.plans.copy(who(a, p), planId);
  }

  private async options(tx: Tx, table: string) {
    return (await this.codes.values(tx, table)).map((v) => ({ key: v.key, label: v.label }));
  }

  private async version(
    tx: Tx,
    v: TransitionPlanRow,
    viewer: TransitionPlanActor,
    youths: readonly { personId: string; name: string }[],
    all: readonly TransitionPlanRow[],
  ) {
    const timeZone = await this.calendar.timeZone(tx);
    const workflow = await this.defs.workflowAt(tx, TRANSITION_PLAN_WORKFLOW, v.workflowVersion);
    const form = (await this.defs.form(tx, TRANSITION_PLAN_FORM)).definition;
    const names = await this.users.names(
      tx,
      [v.submittedBy, v.decidedBy, v.supervisorId].filter((x): x is string => Boolean(x)),
    );
    const userName = (uid: string | null) => (uid ? (names[uid] ?? 'Unknown user') : null);
    const pending = v.status === 'submitted' ? await this.approvals.pendingFor(tx, v.id) : null;
    const snapshot = v.snapshot as TransitionPlanSnapshot;
    const automatic = Object.fromEntries(
      Object.entries(snapshot.sections ?? {}).map(([k, fields]) => [
        k,
        fields.map((f) => forViewer(f, viewer.permissions)),
      ]),
    );
    const editable = EDITABLE.includes(v.status);
    const initial: Record<string, FormResponse> = {};
    for (const s of form.sections) initial[s.key] = await this.plans.initial(tx, v, s.key);
    const categories = new Map(
      (await this.codes.values(tx, 'document-category')).map((c) => [c.key, c.label]),
    );
    const subcategories = new Map(
      (await this.codes.values(tx, 'ytp-document-subcategory')).map((c) => [c.key, c.label]),
    );
    const inProgress = all.some((x) => x.youthPersonId === v.youthPersonId && IN_PROGRESS.includes(x.status));
    return {
      id: v.id,
      version: v.version,
      versionNo: v.versionNo,
      youthPersonId: v.youthPersonId,
      youthName: youths.find((y) => y.personId === v.youthPersonId)?.name ?? 'Unknown person',
      rangeType: v.rangeType,
      rangeLabel: await this.plans.rangeText(tx, v),
      timeFrame: v.timeFrame,
      periodFrom: v.periodFrom,
      periodTo: v.periodTo,
      createdOn: dayIn(v.createdAt, timeZone),
      status: v.status,
      statusLabel: workflow.states.find((s) => s.key === v.status)?.label ?? v.status,
      editable,
      sections: sectionsOf(v),
      initial,
      done: doneSections(form, v),
      automatic,
      snapshotOn: snapshot.takenOn ?? null,
      documents: documentsOf(v).map((d) => ({
        ...d,
        categoryLabel: categories.get(d.category) ?? d.category,
        subcategoryLabel: subcategories.get(d.subcategory) ?? d.subcategory,
      })),
      copiedFromVersionNo: v.copiedFromId
        ? (all.find((x) => x.id === v.copiedFromId)?.versionNo ?? null)
        : null,
      supervisorName: userName(v.supervisorId),
      submittedByName: userName(v.submittedBy),
      submittedOn: v.submittedAt ? dayIn(v.submittedAt, timeZone) : null,
      decidedByName: userName(v.decidedBy),
      decidedOn: v.decidedAt ? dayIn(v.decidedAt, timeZone) : null,
      approvedOn:
        v.decidedAt && ['approved', 'superseded'].includes(v.status) ? dayIn(v.decidedAt, timeZone) : null,
      decisionNote: v.decisionNote,
      checks: editable ? await this.approvalsOfPlans.checks(tx, v) : [],
      canCopy: !inProgress,
      approval:
        pending && mayDecide(pending, { userId: viewer.actor.userId, caps: viewer.caps })
          ? { id: pending.id, version: pending.version }
          : null,
    };
  }
}
