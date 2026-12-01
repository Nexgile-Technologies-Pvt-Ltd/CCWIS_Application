import { ForbiddenError } from '@ccwis/contracts';
import { payment, paymentRun, placementValidation } from '@ccwis/db';
import { Body, Controller, Get, Inject, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { asc, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { listableCases, SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { PROVIDER_DIRECTORY, type ProviderDirectory } from '../../provider/provider.api.js';
import { SubsidyPayments } from './subsidy-run.js';
import { PaPayments } from './pa-payments.js';
import { AncillaryPayments } from './ancillary-payments.js';
import { AncillaryAdjustments } from './ancillary-adjustments.js';
import { MaintenanceAdjustments } from './maintenance-adjustments.js';
import { ReceivableRuns } from './receivable-runs.js';
import { FinanceService } from './finance.service.js';

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM');
const MonthBody = z.object({ month });
/** Finance staff who see every validation of the month, within their data scope (increment 139). */
const FINANCE_STAFF = ['finance.payment.use', 'finance.payment.approve'];
const RunBody = z.object({
  month,
  type: z.enum(['maintenance', 'subsidy', 'vendor', 'ancillary']).default('maintenance'),
});

/** Placement validation and maintenance payment runs (increment 14), explicit commands (§6.8). */
@Controller('finance')
export class FinanceController {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly finance: FinanceService,
    private readonly subsidies: SubsidyPayments,
    private readonly vendors: PaPayments,
    private readonly ancillary: AncillaryPayments,
    private readonly adjustments: AncillaryAdjustments,
    private readonly maintenance: MaintenanceAdjustments,
    private readonly receivables: ReceivableRuns,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
  ) {}

  /** Workers see the months of their own cases; finance sees every row of the month. */
  @Get('validations')
  @RequirePermission('finance.validation.read', 'read')
  validations(
    @Query('month') m: string | undefined,
    @Query('scope') scope: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const caps = capabilitiesOf(p.permissions);
    const s = parseBody(z.enum(['mine', 'all']).default('mine'), scope);
    const mo = parseBody(month, m);
    return this.uow.run(a, async (tx) => {
      if (s === 'all' && !FINANCE_STAFF.some((k) => caps.includes(k)))
        throw new ForbiddenError('Only finance staff see every validation.');
      const all = await tx.db
        .select()
        .from(placementValidation)
        .where(eq(placementValidation.periodMonth, `${mo}-01`))
        .orderBy(asc(placementValidation.serviceFrom));
      // Increment 139: one batch read of the cases; 'mine' is the worker's and supervisor's cases,
      // 'all' the cases in the finance staff's scope; sealed and restricted rows drop out.
      const keys = s === 'mine' ? [] : FINANCE_STAFF.filter((k) => caps.includes(k));
      const contexts = await listableCases(
        this.cases,
        tx,
        caps,
        keys,
        all.map((r) => r.caseId),
      );
      const rows = all.filter((r) => contexts.has(r.caseId));
      const children = new Map(
        (await this.persons.summaries(tx, [...new Set(rows.map((r) => r.childPersonId))])).map((p) => [
          p.id,
          p,
        ]),
      );
      const providers = new Map<string, string>();
      for (const id of new Set(rows.map((r) => r.providerRefId)))
        providers.set(id, (await this.providers.get(tx, id)).name);
      const out = [];
      for (const r of rows) {
        const ctx = contexts.get(r.caseId)!;
        const child = children.get(r.childPersonId);
        out.push({
          childName: child ? `${child.givenName} ${child.familyName}` : 'Unknown person',
          providerName: providers.get(r.providerRefId) ?? 'Unknown provider',
          caseNumber: ctx.caseNumber,
          id: r.id,
          version: r.version,
          status: r.status,
          serviceFrom: r.serviceFrom,
          serviceTo: r.serviceTo,
          days: r.days,
          exceptions: r.exceptions ?? [],
          caseId: r.caseId,
        });
      }
      return out;
    });
  }

  @Post('validations/generate')
  @RequirePermission('finance.payment.use', 'use')
  generate(@Body() b: unknown, @CurrentActor() a: ActorContext) {
    return this.finance.generate(a, parseBody(MonthBody, b).month);
  }

  @Post('validations/:id/validate')
  @RequirePermission('finance.validation.use', 'use')
  validate(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.finance.validate(a, id, capabilitiesOf(p.permissions));
  }

  @Get('runs')
  @RequirePermission('finance.payment.read', 'read')
  runs(@CurrentActor() a: ActorContext) {
    return this.uow.run(a, (tx) =>
      tx.db.select().from(paymentRun).orderBy(desc(paymentRun.createdAt)).limit(100),
    );
  }

  @Get('runs/:id')
  @RequirePermission('finance.payment.read', 'read')
  run(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const caps = capabilitiesOf(p.permissions);
    return this.uow.run(a, async (tx) => {
      const run = await this.finance.run(tx, id);
      const all = await tx.db
        .select()
        .from(payment)
        .where(eq(payment.runId, id))
        .orderBy(asc(payment.serviceFrom));
      // Increment 273: the subsidy run's lines, with the payee's name.
      const subsidy = run.type === 'subsidy' ? await this.subsidies.forRun(tx, id) : [];
      const vendor = run.type === 'vendor' ? await this.vendors.forRun(tx, id) : [];
      const ancillary = run.type === 'ancillary' ? await this.ancillary.forRun(tx, id) : [];
      const ancillaryAdj = run.type === 'ancillary' ? await this.adjustments.forRun(tx, id) : [];
      const maintenanceAdj = run.type === 'maintenance' ? await this.maintenance.forRun(tx, id) : [];
      const receivables = await this.receivables.forRun(tx, id);
      // Increment 139: rows of cases outside the user's finance.payment.read scope, sealed or
      // restricted cases are left out; the run's totals are the run's own.
      const groups = [all, subsidy, vendor, ancillary, ancillaryAdj, maintenanceAdj];
      const ids = [...groups, receivables.raised, receivables.offsets].flat().map((r) => r.caseId);
      const shown = await listableCases(this.cases, tx, caps, ['finance.payment.read'], ids);
      const keep = <T extends { caseId: string | null }>(rows: readonly T[]) =>
        rows.filter((r) => !r.caseId || shown.has(r.caseId));
      const payments = [];
      for (const r of keep(all)) payments.push({ ...r, ...(await this.names(tx, r)) });
      // Increment 141 (product owner 2026-11-01): the header totals count every row, so the page
      // says how many it does not show; only the counts, nothing about the cases.
      const hiddenOf = (rows: readonly { caseId: string | null }[][]) =>
        rows.reduce((n, g) => n + g.length - keep(g).length, 0);
      return {
        ...run,
        hidden: {
          payments: hiddenOf([all, subsidy, vendor, ancillary]),
          other: hiddenOf([ancillaryAdj, maintenanceAdj, receivables.raised, receivables.offsets]),
        },
        payments,
        subsidyPayments: await this.withNames(tx, keep(subsidy)),
        vendorPayments: keep(vendor),
        ancillaryPayments: keep(ancillary),
        ancillaryAdjustments: keep(ancillaryAdj),
        maintenanceAdjustments: keep(maintenanceAdj),
        receivables: { raised: keep(receivables.raised), offsets: keep(receivables.offsets) },
      };
    });
  }

  @Post('runs')
  @RequirePermission('finance.payment.use', 'use')
  create(@Body() b: unknown, @CurrentActor() a: ActorContext) {
    const body = parseBody(RunBody, b);
    return this.finance.createRun(a, body.month, body.type);
  }

  @Post('runs/:id/transitions/submit')
  @RequirePermission('finance.payment.use', 'use')
  submit(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.finance.submit(a, id, capabilitiesOf(p.permissions));
  }

  @Post('runs/:id/transitions/cancel')
  @RequirePermission('finance.payment.use', 'use')
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.finance.cancel(a, id, capabilitiesOf(p.permissions));
  }

  /** The child's and the payee's names on each subsidy line. */
  private async withNames<T extends { childPersonId: string; providerRefId: string }>(
    tx: Tx,
    rows: readonly T[],
  ) {
    const out = [];
    for (const r of rows) out.push({ ...r, ...(await this.names(tx, r)) });
    return out;
  }

  private async names(tx: Tx, r: { childPersonId: string; providerRefId: string }) {
    const [child] = await this.persons.summaries(tx, [r.childPersonId]);
    const provider = await this.providers.get(tx, r.providerRefId);
    return {
      childName: child ? `${child.givenName} ${child.familyName}` : 'Unknown person',
      providerName: provider.name,
    };
  }
}
