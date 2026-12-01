import { randomUUID } from 'node:crypto';
import { ForbiddenError, InvalidTransitionError, ValidationError } from '@ccwis/contracts';
import { icpcRequest } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { addBusinessDaysOn } from '../../../common/business-days.js';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { assertNotSealedCase, SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import {
  agencyHolidays,
  assertCodes,
  CODE_TABLE_READER,
  type CodeTableReader,
} from '../../config/config.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import {
  DEFINITION_READER,
  type DefinitionReader,
  NUMBERING,
  type Numbering,
  TIMERS,
  type Timers,
} from '../../workflow/workflow.api.js';
import { ICPC_RECORD } from '../icpc.api.js';
import {
  IcpcRequests,
  PRIORITY_SUBMIT_TIMER,
  priorityClosure,
  type RequestRow,
  WORKFLOW,
} from './icpc-requests.js';

export interface PriorityInput {
  readonly priority: boolean;
  readonly priorityReason?: string | undefined;
  readonly priorityOrderOn?: string | undefined;
}
export interface PlacementStatusInput {
  readonly status: string;
  readonly on: string;
  readonly reason?: string | undefined;
  readonly newPlacement?: string | undefined;
  /** When the ICPC-100B went to the compact administrator. */
  readonly sentOn?: string | undefined;
}
interface PlacementStatusEntry extends PlacementStatusInput {
  readonly by: string;
  readonly at: string;
}

const invalid = (field: string, code: string, message: string) =>
  new ValidationError(message, [{ field, code, message }]);

/**
 * Increment 180 (fidelity audit ICPC-5, ICPC-8, ICPC-14, ICPC-21; M2 `mn-icpc-request`,
 * `icpc-closure`): the family worker's priority request under ICPC Regulation No. 7 (Form 101 joins
 * the checklist; a task to send it to the compact administrator within the business days of
 * `icpc.priority-closure`), copying a request (a new draft with the same details, its own checklist)
 * and the Form 100B placement status (placed, changed, ended) while the receiving state supervises.
 */
@Injectable()
export class IcpcRequestExtras {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly requests: IcpcRequests,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(NUMBERING) private readonly numbering: Numbering,
    @Inject(TIMERS) private readonly timers: Timers,
  ) {}

  priority(
    actor: ActorContext,
    id: string,
    input: PriorityInput,
    caps: readonly string[],
    expected?: number,
  ) {
    return this.work(actor, id, caps, async (tx, row, ctx) => {
      assertVersion(row.version, expected, 'ICPC request');
      if (row.status !== 'draft') throw new InvalidTransitionError('Only a draft request can be changed.');
      if (input.priority) {
        const types = String((await priorityClosure(this.defs, tx, 'priority-placement-types')) ?? '').split(
          ',',
        );
        if (!types.includes(row.placementType))
          throw invalid(
            'priority',
            'NOT_ELIGIBLE',
            'A priority request is for a placement with a parent, relative or guardian.',
          );
        if (!input.priorityReason)
          throw invalid('priorityReason', 'REQUIRED', "Give the court's ground for the priority.");
        if (!input.priorityOrderOn)
          throw invalid('priorityOrderOn', 'REQUIRED', "Give the date of the court's order.");
        await assertCodes(tx, this.codes, [
          { field: 'priorityReason', table: 'icpc-priority-reason', value: input.priorityReason },
        ]);
        if (input.priorityOrderOn > (await this.calendar.today(tx)))
          throw invalid('priorityOrderOn', 'IN_FUTURE', 'The date cannot be in the future.');
      }
      await this.requests.save(tx, row, {
        priority: input.priority,
        priorityReason: input.priority ? (input.priorityReason ?? null) : null,
        priorityOrderOn: input.priority ? (input.priorityOrderOn ?? null) : null,
      });
      await this.timers.satisfy(tx, row.id, PRIORITY_SUBMIT_TIMER);
      if (input.priority) {
        const days = Number(await priorityClosure(this.defs, tx, 'priority-submit-business-days')) || 3;
        const dueOn = addBusinessDaysOn(input.priorityOrderOn!, days, await agencyHolidays(tx, this.codes));
        await this.timers.start(tx, {
          recordType: ICPC_RECORD,
          recordId: row.id,
          key: PRIORITY_SUBMIT_TIMER,
          label: `Send the priority ICPC request to the compact administrator · ${row.requestNumber}`,
          dueAt: new Date(`${dueOn}T12:00:00Z`),
          ownerUserId: ctx.familyWorkerId ?? actor.userId,
          ruleRef: 'icpc.priority-closure#priority-submit-business-days (ICPC Regulation No. 7)',
        });
      }
      await tx.audit({
        action: 'icpc.request-priority',
        entityType: ICPC_RECORD,
        entityId: id,
        after: { ...input },
      });
      return this.requests.load(tx, id);
    });
  }

  /** A new draft with the same receiving state, placement and resource; for the same or other children. */
  copy(
    actor: ActorContext,
    id: string,
    childPersonIds: readonly string[] | undefined,
    caps: readonly string[],
  ) {
    return this.work(actor, id, caps, async (tx, row, ctx) => {
      const children = new Set(ctx.members.filter((m) => m.roles.includes('child')).map((m) => m.personId));
      const targets = childPersonIds?.length ? [...new Set(childPersonIds)] : [row.childPersonId];
      if (targets.some((c) => !children.has(c)))
        throw invalid('childPersonIds', 'INVALID', 'Choose children of this case.');
      const { definition, version } = await this.defs.currentWorkflow(tx, WORKFLOW);
      const batchId = randomUUID();
      const created: RequestRow[] = [];
      for (const childPersonId of targets) {
        const [copy] = await tx.db
          .insert(icpcRequest)
          .values({
            agencyId: actor.agencyId,
            caseId: row.caseId,
            childPersonId,
            batchId,
            requestNumber: await this.numbering.next(tx, 'icpc'),
            receivingState: row.receivingState,
            placementType: row.placementType,
            resourceName: row.resourceName,
            resourceAddress: row.resourceAddress,
            priority: row.priority,
            priorityReason: row.priorityReason,
            priorityOrderOn: row.priorityOrderOn,
            copiedFromId: row.id,
            status: definition.initial,
            workflowVersion: version,
            createdBy: actor.userId,
            updatedBy: actor.userId,
          })
          .returning();
        created.push(copy!);
      }
      await tx.audit({
        action: 'icpc.request-copied',
        entityType: ICPC_RECORD,
        entityId: id,
        after: { numbers: created.map((r) => r.requestNumber), batchId },
      });
      return created;
    });
  }

  /** ICPC-100B: the placement was made, changed or ended, once the receiving state approved it. */
  placementStatus(
    actor: ActorContext,
    id: string,
    input: PlacementStatusInput,
    caps: readonly string[],
    expected?: number,
  ) {
    return this.work(actor, id, caps, async (tx, row) => {
      assertVersion(row.version, expected, 'ICPC request');
      if (row.status !== 'approved')
        throw new InvalidTransitionError(
          'The placement status is reported once the receiving state approved the placement.',
        );
      await assertCodes(tx, this.codes, [
        { field: 'status', table: 'icpc-placement-status', value: input.status },
      ]);
      const today = await this.calendar.today(tx);
      for (const [field, on] of [
        ['on', input.on],
        ['sentOn', input.sentOn],
      ] as const)
        if (on && on > today) throw invalid(field, 'IN_FUTURE', 'The date cannot be in the future.');
      const entries = (row.placementStatus as PlacementStatusEntry[] | null) ?? [];
      const last = entries.at(-1);
      if (input.status !== 'placed' && (!last || last.status === 'terminated'))
        throw invalid('status', 'NOT_PLACED', 'Report the placement made first.');
      if (input.status === 'placed' && last && last.status !== 'terminated')
        throw invalid('status', 'ALREADY_PLACED', 'The child is already placed; report a change instead.');
      if (last && input.on < last.on)
        throw invalid('on', 'BEFORE_LAST', 'The date is before the last status.');
      if (input.status !== 'placed' && !input.reason?.trim())
        throw invalid('reason', 'REQUIRED', 'Give the reason for the change or the end of the placement.');
      if (input.status === 'changed' && !input.newPlacement?.trim())
        throw invalid('newPlacement', 'REQUIRED', 'Name the new placement.');
      const entry: PlacementStatusEntry = {
        status: input.status,
        on: input.on,
        ...(input.reason?.trim() ? { reason: input.reason.trim() } : {}),
        ...(input.newPlacement?.trim() ? { newPlacement: input.newPlacement.trim() } : {}),
        ...(input.sentOn ? { sentOn: input.sentOn } : {}),
        by: actor.userId,
        at: tx.now.toISOString(),
      };
      await this.requests.save(tx, row, { placementStatus: [...entries, entry] });
      await tx.audit({
        action: 'icpc.placement-status',
        entityType: ICPC_RECORD,
        entityId: id,
        after: { ...input },
      });
      return this.requests.load(tx, id);
    });
  }

  private work<T>(
    actor: ActorContext,
    id: string,
    caps: readonly string[],
    fn: (tx: Tx, row: RequestRow, ctx: Awaited<ReturnType<ServiceCases['context']>>) => Promise<T>,
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.requests.load(tx, id);
      const ctx = await this.cases.context(tx, row.caseId);
      if (!caps.includes('icpc.request.use') || ctx.familyWorkerId !== actor.userId)
        throw new ForbiddenError('Only the family worker of this case works its ICPC requests.');
      assertNotSealedCase(ctx);
      return fn(tx, row, ctx);
    });
  }
}
