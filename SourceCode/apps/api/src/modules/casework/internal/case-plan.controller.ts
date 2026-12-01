import { Body, Controller, Get, Headers, Inject, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { parseBody, parseIfMatch } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import {
  capabilitiesOf,
  RequirePermission,
  USER_DIRECTORY,
  type UserDirectory,
} from '../../authz/authz.api.js';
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
import { type CasePlanSnapshot, CasePlanSnapshots } from './case-plan-snapshot.js';
import { forViewer } from './case-plan-sources.js';
import {
  type CasePlanActor,
  type CasePlanRow,
  CASE_PLAN_QUESTIONS,
  CASE_PLAN_WORKFLOW,
  CasePlanService,
} from './case-plan.service.js';
import { assertCanRead, loadCase, members } from './casework.store.js';
import { dayIn } from './ooh-fact-port.js';
import { mayDecide } from './permanency-plan-facts.js';
import { activeRemovals } from './removal.store.js';

const CreateBody = z.object({
  childPersonId: z.string().uuid(),
  timeFrame: z.string().trim().min(1).max(64),
});
const SaveBody = z.object({
  answers: z.record(z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(z.string())])),
});

/** Every permission the viewer holds at any level (a source's read permission is a read grant). */
const held = (p: Principal) => new Set([...(p.permissions ?? new Map()).keys()]);
const who = (a: ActorContext, p: Principal): CasePlanActor => ({
  actor: a,
  caps: capabilitiesOf(p.permissions),
  permissions: held(p),
});

/**
 * Increment 239 (OOH-45, OOH-46, B11, B15): the Case Plan tab of a service case. The supervisor
 * decides through the approvals queue (`POST work/approvals/:id/decide`); the view names the
 * pending approval when the signed-in supervisor may decide it.
 */
@Controller('casework')
export class CasePlanController {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly plans: CasePlanService,
    private readonly snapshots: CasePlanSnapshots,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
  ) {}

  @Get('cases/:id/case-plans')
  @RequirePermission('casework.case.read', 'read')
  view(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const viewer = who(a, p);
    return this.uow.run(a, async (tx) => {
      await assertCanRead(tx, await loadCase(tx, id), a, viewer.caps);
      const timeZone = await this.calendar.timeZone(tx);
      const today = await this.calendar.today(tx);
      const removals = await activeRemovals(tx, id);
      const childIds = (await members(tx, id))
        .filter((m) => m.roles.includes('child'))
        .map((m) => m.personId);
      const people = new Map((await this.persons.summaries(tx, childIds)).map((x) => [x.id, x]));
      const children = childIds.map((personId) => {
        const removedAt = removals
          .filter((r) => r.childPersonId === personId)
          .map((r) => r.removedAt)
          .sort((x, y) => y.getTime() - x.getTime())[0];
        const person = people.get(personId);
        return {
          personId,
          name: person ? `${person.givenName} ${person.familyName}` : 'Unknown person',
          inCare: Boolean(removedAt),
          removalOn: removedAt ? dayIn(removedAt, timeZone) : null,
        };
      });
      const versions = await this.plans.versions(tx, id);
      return {
        today,
        timeFrames: await this.plans.timeFrames(tx),
        sections: await this.snapshots.sections(tx),
        questions: (await this.defs.form(tx, CASE_PLAN_QUESTIONS)).definition,
        children,
        versions: await Promise.all(
          versions.map((v) => this.version(tx, v, viewer, timeZone, today, children)),
        ),
      };
    });
  }

  @Post('cases/:id/case-plans')
  @RequirePermission('casework.case.use', 'use')
  create(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.plans.create(who(a, p), id, parseBody(CreateBody, b));
  }

  /** SAVE (If-Match): the numbered answers as a draft. */
  @Put('case-plans/:planId')
  @RequirePermission('casework.case.use', 'use')
  save(
    @Param('planId', ParseUUIDPipe) planId: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.plans.save(who(a, p), planId, parseBody(SaveBody, b).answers, parseIfMatch(ifMatch));
  }

  /** The paper-plane button: send for supervisor approval. */
  @Post('case-plans/:planId/transitions/submit')
  @RequirePermission('casework.case.use', 'use')
  submit(
    @Param('planId', ParseUUIDPipe) planId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.plans.submit(who(a, p), planId);
  }

  private async version(
    tx: Tx,
    v: CasePlanRow,
    viewer: CasePlanActor,
    timeZone: string,
    today: string,
    children: readonly { personId: string; name: string }[],
  ) {
    const frames = await this.plans.timeFrames(tx);
    const workflow = await this.defs.workflowAt(tx, CASE_PLAN_WORKFLOW, v.workflowVersion);
    const names = await this.users.names(
      tx,
      [v.submittedBy, v.decidedBy].filter((x): x is string => Boolean(x)),
    );
    const userName = (uid: string | null) => (uid ? (names[uid] ?? 'Unknown user') : null);
    const pending = v.status === 'submitted' ? await this.approvals.pendingFor(tx, v.id) : null;
    const snapshot = v.snapshot as CasePlanSnapshot;
    const sections = Object.fromEntries(
      Object.entries(snapshot.sections ?? {}).map(([k, fields]) => [
        k,
        fields.map((f) => forViewer(f, viewer.permissions)),
      ]),
    );
    const editable = ['draft', 'returned'].includes(v.status);
    return {
      id: v.id,
      version: v.version,
      versionNo: v.versionNo,
      childPersonId: v.childPersonId,
      childName: children.find((c) => c.personId === v.childPersonId)?.name ?? 'Unknown person',
      timeFrame: v.timeFrame,
      timeFrameLabel: frames.find((f) => f.frame === v.timeFrame)?.label ?? v.timeFrame,
      periodFrom: v.periodFrom,
      periodTo: v.periodTo,
      status: v.status,
      statusLabel: workflow.states.find((s) => s.key === v.status)?.label ?? v.status,
      editable,
      answers: v.answers as Record<string, unknown>,
      formVersion: v.formVersion,
      sections,
      snapshotOn: snapshot.takenOn ?? null,
      childAge: snapshot.age ?? null,
      submittedByName: userName(v.submittedBy),
      submittedOn: v.submittedAt ? dayIn(v.submittedAt, timeZone) : null,
      decidedByName: userName(v.decidedBy),
      decidedOn: v.decidedAt ? dayIn(v.decidedAt, timeZone) : null,
      decisionNote: v.decisionNote,
      reviewDueOn: v.status === 'approved' ? v.reviewDueOn : null,
      reviewStatus:
        v.status === 'approved' && v.reviewDueOn ? (v.reviewDueOn < today ? 'overdue' : 'due') : null,
      checks: editable ? await this.plans.checks(tx, v) : [],
      approval:
        pending && mayDecide(pending, { userId: viewer.actor.userId, caps: viewer.caps })
          ? { id: pending.id, version: pending.version }
          : null,
    };
  }
}
