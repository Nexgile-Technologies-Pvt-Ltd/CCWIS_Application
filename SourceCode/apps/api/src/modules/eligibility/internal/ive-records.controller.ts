import { Controller, Get, Inject, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ForbiddenError } from '@ccwis/contracts';
import { assistanceDetermination, iveDetermination } from '@ccwis/db';
import { asc, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import {
  capabilitiesOf,
  RequirePermission,
  USER_DIRECTORY,
  type UserDirectory,
} from '../../authz/authz.api.js';
import { SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import {
  CurrentActor,
  CurrentPrincipal,
  type Principal,
  TENANT_CALENDAR,
  type TenantCalendar,
} from '../../platform/platform.api.js';
import { APPROVAL_QUEUE, type ApprovalQueue } from '../../workflow/workflow.api.js';
import { IVE_RECORD } from '../eligibility.api.js';
import { IVE_APPROVE, IVE_ASSIGN, iveReadRefusal } from './ive-access.js';
import { IveEvaluator } from './ive-evaluator.js';
import { buildReport, IVE_REPORTS, type IveReportKey } from './ive-reports.js';
import { IveService } from './ive.service.js';

/** CJAMS Approvals radio (FD 11 img20): Review = waiting, Approved, Rejected = returned. */
const APPROVAL_STATUS: Record<string, string> = {
  pending: 'review',
  approved: 'approved',
  returned: 'rejected',
};
const ApprovalsQuery = z.object({
  status: z.enum(['review', 'approved', 'rejected', 'all']).default('review'),
  clientId: z.string().trim().max(100).optional(),
  program: z.enum(['foster-care', 'adoption', 'guardianship', 'adoption-applicability']).optional(),
});

/**
 * Increment 188 (IVE-FC-3, FC-65, FC-8, FC-10, FC-62): the IV-E Supervisor dashboard's Approvals tab,
 * the person's Foster Care History, and the determination's Disposition and Reports.
 */
@Controller('eligibility')
export class IveRecordsController {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly ive: IveService,
    private readonly evaluator: IveEvaluator,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
  ) {}

  /**
   * IVE-FC-65 (FD 11 img20): the approval requests of the IV-E determinations the supervisor
   * oversees: Child Name, Client ID, Requested From, Requested On, Requested To, Approval Status,
   * Program Type, Review Period.
   */
  @Get('approvals')
  @RequirePermission('eligibility.ive.read', 'read')
  approvalList(
    @Query() query: Record<string, unknown>,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const caps = capabilitiesOf(p.permissions);
    const q = parseBody(ApprovalsQuery, query);
    return this.uow.run(a, async (tx) => {
      if (!caps.includes(IVE_APPROVE) && !caps.includes(IVE_ASSIGN))
        throw new ForbiddenError('Only the IV-E supervisor sees the IV-E approvals.');
      const fc = await tx.db
        .select()
        .from(iveDetermination)
        .orderBy(desc(iveDetermination.updatedAt))
        .limit(500);
      const aa = await tx.db
        .select()
        .from(assistanceDetermination)
        .orderBy(desc(assistanceDetermination.updatedAt))
        .limit(500);
      const subjects = [
        ...fc.map((r) => ({ ...r, program: 'foster-care' })),
        ...aa.map((r) => ({
          ...r,
          program: r.kind === 'aca' ? 'adoption-applicability' : r.program,
        })),
      ];
      const facts = await this.cases.readFacts(tx, [...new Set(subjects.map((r) => r.caseId))]);
      const visible = subjects.filter((r) => {
        const ctx = facts.get(r.caseId);
        return !ctx || iveReadRefusal(ctx, r, a, caps) === null;
      });
      const byId = new Map(visible.map((r) => [r.id, r]));
      const history = (await this.approvals.historyFor(tx, [...byId.keys()])).filter(
        (h) => APPROVAL_STATUS[h.status] && (q.status === 'all' || APPROVAL_STATUS[h.status] === q.status),
      );
      const people = await this.persons.summaries(tx, [...new Set(visible.map((r) => r.childPersonId))]);
      const names = await this.users.names(
        tx,
        history.flatMap((h) => [h.submittedBy, h.assignedTo ?? '', h.decidedBy ?? '']),
      );
      return history
        .map((h) => {
          const r = byId.get(h.recordId)!;
          const child = people.find((x) => x.id === r.childPersonId);
          const to = h.decidedBy ?? h.assignedTo;
          return {
            id: h.id,
            recordId: h.recordId,
            link: r.program === 'foster-care' ? 'determinations' : 'assistance',
            child: child
              ? { name: `${child.givenName} ${child.familyName}`, personNumber: child.personNumber }
              : null,
            requestedFrom: names[h.submittedBy] ?? '',
            requestedOn: h.submittedAt,
            requestedTo: to ? (names[to] ?? '') : 'IV-E supervisors',
            approvalStatus: APPROVAL_STATUS[h.status]!,
            program: r.program,
            periodNo: r.periodNo,
            periodStart: r.periodStart,
            periodEnd: r.periodEnd,
          };
        })
        .filter(
          (x) =>
            (!q.program || x.program === q.program) &&
            (!q.clientId || (x.child?.personNumber ?? '').toLowerCase().includes(q.clientId.toLowerCase())),
        );
    });
  }

  /**
   * IVE-FC-8 (S3-FC r10–r14 "Search with Person ID → Foster Care History → Removal ID → IV-E
   * details"): the child's removal episodes with their IV-E foster care periods.
   */
  @Get('persons/:personId/foster-care-history')
  @RequirePermission('eligibility.ive.read', 'read')
  history(
    @Param('personId', ParseUUIDPipe) personId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const caps = capabilitiesOf(p.permissions);
    return this.uow.run(a, async (tx) => {
      const rows = await tx.db
        .select()
        .from(iveDetermination)
        .where(eq(iveDetermination.childPersonId, personId))
        .orderBy(asc(iveDetermination.periodNo));
      const facts = await this.cases.readFacts(tx, [...new Set(rows.map((r) => r.caseId))]);
      const readable = rows.filter((r) => {
        const ctx = facts.get(r.caseId);
        return r.type === 'foster-care' && (!ctx || iveReadRefusal(ctx, r, a, caps) === null);
      });
      const day = await this.dayOf(tx);
      const out = [];
      for (const removalId of new Set(readable.map((r) => r.removalEpisodeId))) {
        const f = await this.cases.removalFacts(tx, removalId);
        const episodes = (await this.cases.removalsOfCase?.(tx, f.caseId)) ?? [];
        const mine = readable.filter((r) => r.removalEpisodeId === removalId);
        out.push({
          removalId,
          episodeNo: episodes.find((e) => e.id === removalId)?.episodeNo ?? null,
          caseNumber: f.caseNumber,
          removedOn: day(f.removedAt),
          exitOn: f.exitAt ? day(f.exitAt) : null,
          manner: f.manner,
          determinations: mine.map((r) => ({
            id: r.id,
            periodNo: r.periodNo,
            periodStart: r.periodStart ?? day(f.removedAt),
            periodEnd: r.periodEnd,
            status: r.status,
            outcome: r.outcome,
          })),
        });
      }
      return out.sort((x, y) => y.removedOn.localeCompare(x.removedOn));
    });
  }

  /** IVE-FC-10 Disposition: every approval request of the determination with its decision. */
  @Get('determinations/:id/disposition')
  @RequirePermission('eligibility.ive.read', 'read')
  disposition(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.uow.run(a, async (tx) => {
      await this.readable(tx, id, a, capabilitiesOf(p.permissions));
      const history = await this.approvals.historyFor(tx, [id]);
      const names = await this.users.names(
        tx,
        history.flatMap((h) => [h.submittedBy, h.assignedTo ?? '', h.decidedBy ?? '']),
      );
      return history.map((h) => ({
        id: h.id,
        title: h.title,
        submittedBy: names[h.submittedBy] ?? '',
        submittedAt: h.submittedAt,
        assignedTo: h.assignedTo ? (names[h.assignedTo] ?? '') : null,
        status: h.status,
        decidedBy: h.decidedBy ? (names[h.decidedBy] ?? '') : null,
        decidedAt: h.decidedAt,
        note: h.note,
      }));
    });
  }

  /** IVE-FC-62: a worksheet of the initial determination, for printing or saving as PDF (audited). */
  @Get('determinations/:id/reports/:report')
  @RequirePermission('eligibility.ive.read', 'read')
  report(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('report') report: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const key = parseBody(z.enum(Object.keys(IVE_REPORTS) as [IveReportKey, ...IveReportKey[]]), report);
    return this.uow.run(a, async (tx) => {
      const row = await this.readable(tx, id, a, capabilitiesOf(p.permissions));
      const f = await this.cases.removalFacts(tx, row.removalEpisodeId);
      const [child] = await this.persons.summaries(tx, [row.childPersonId]);
      const params = await this.evaluator.parameters(tx, []);
      const out = await buildReport(key, row, {
        child: {
          name: child ? `${child.givenName} ${child.familyName}` : '',
          personNumber: child?.personNumber ?? '',
          birthDate: child?.birthDate ?? null,
        },
        caseNumber: f.caseNumber,
        removedOn: (await this.dayOf(tx))(f.removedAt),
        manner: f.manner,
        generatedOn: await this.calendar.today(tx),
        assetLimitCents: params.assetLimit * 100,
        label: async (table, value) =>
          value ? ((await this.codes.labelOf(tx, table, value)) ?? value) : '—',
      });
      await tx.audit({
        action: 'eligibility.ive-report-printed',
        entityType: IVE_RECORD,
        entityId: id,
        after: { report: key },
      });
      return out;
    });
  }

  private async readable(tx: Tx, id: string, a: ActorContext, caps: readonly string[]) {
    const row = await this.ive.load(tx, id);
    const ctx = (await this.cases.readFacts(tx, [row.caseId])).get(row.caseId);
    const refusal = ctx ? iveReadRefusal(ctx, row, a, caps) : null;
    if (refusal) throw new ForbiddenError(refusal);
    return row;
  }

  private async dayOf(tx: Tx) {
    const tz = await this.calendar.timeZone(tx);
    return (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(d);
  }
}
