import { PROVIDER_DIRECTORY, type ProviderDirectory } from '../../provider/provider.api.js';
import { createHmac } from 'node:crypto';
import { APP_CONFIG, type AppConfig } from '../../../infrastructure/app-config.js';
import {
  ConcurrencyConflictError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '@ccwis/contracts';
import { afcarsRecord, afcarsRun } from '@ccwis/db';
import { evaluate } from '@ccwis/engine-rules';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import {
  type AfcarsEpisode,
  CASEWORK_AFCARS_SOURCE,
  type CaseworkAfcarsSource,
} from '../../casework/casework.api.js';
import { COURT_READER, type CourtReader } from '../../court/court.api.js';
import { IVE_FUNDING, type IveFunding } from '../../eligibility/eligibility.api.js';
import { FINANCE_AFCARS_SOURCE, type FinanceAfcarsSource } from '../../finance/finance.api.js';
import { ICWA_AFCARS_SOURCE, type IcwaAfcarsSource } from '../../icwa/icwa.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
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
import { AFCARS_RUN_RECORD } from '../reporting.api.js';
import { type AfcarsMapper, deriveAfcarsRecord, summarise } from './afcars-derive.js';
import { AFCARS_ELEMENTS } from './afcars-elements.js';
import { historyFor, providerAt } from './afcars-history.js';
import { AfcarsTransmission } from './afcars-transmission.js';

type RunRow = typeof afcarsRun.$inferSelect;
const WORKFLOW = 'reporting.afcars-run';
const MAPPING = 'reporting.afcars-mapping';
const PARAMETERS = 'reporting.afcars-parameters';

/** The report period that starts on the date: October–March or April–September (1355.43(a)). */
export function reportPeriod(start: string): { start: string; end: string } {
  const [y, m, d] = start.split('-').map(Number);
  if (d !== 1 || (m !== 10 && m !== 4))
    throw new ValidationError('A report period starts on 1 October or 1 April.', [
      { field: 'periodStart', code: 'NOT_A_PERIOD', message: 'Choose 1 October or 1 April.' },
    ]);
  return { start, end: m === 10 ? `${y! + 1}-03-31` : `${y}-09-30` };
}

/**
 * AFCARS 2020 out-of-home care file (45 CFR 1355.40–1355.47; increment 31). The data lead generates
 * the period's file from the source data, works the errors in the source records, regenerates, and
 * sends the file for approval (QA-2). Transmission to the Children's Bureau stays manual.
 * Federal extract: second human review required.
 */
@Injectable()
export class AfcarsService implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(CASEWORK_AFCARS_SOURCE) private readonly casework: CaseworkAfcarsSource,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(IVE_FUNDING) private readonly funding: IveFunding,
    @Inject(COURT_READER) private readonly court: CourtReader,
    @Inject(ICWA_AFCARS_SOURCE) private readonly icwa: IcwaAfcarsSource,
    @Inject(FINANCE_AFCARS_SOURCE) private readonly finance: FinanceAfcarsSource,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
    private readonly transmission: AfcarsTransmission,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      kinds: ['reporting.afcars-run'],
      decide: (tx, r, d, n, a) => this.decide(tx, r, d, n, a),
    });
  }

  generate(actor: ActorContext, periodStart: string) {
    return this.uow.run(actor, async (tx) => {
      const period = reportPeriod(periodStart);
      const earlier = await tx.db
        .select()
        .from(afcarsRun)
        .where(
          and(
            eq(afcarsRun.periodStart, period.start),
            inArray(afcarsRun.status, ['generated', 'returned', 'submitted', 'approved']),
          ),
        );
      if (earlier.some((r) => r.status === 'submitted'))
        throw new InvalidTransitionError('A file for this period is waiting for approval.');
      for (const r of earlier) await this.save(tx, r, { status: 'superseded' });

      const key = this.config.AFCARS_RECORD_KEY;
      if (!key)
        throw new ValidationError('The AFCARS record number key (AFCARS_RECORD_KEY) is not configured.', []);
      const mapping = await this.defs.rule(tx, MAPPING);
      const map: AfcarsMapper = (element, code) => {
        const out = evaluate(mapping, { element, code }).outputs[0];
        return out
          ? { value: String(out['value']), fosterFamilyHome: String(out['fosterFamilyHome'] ?? '') }
          : null;
      };
      const parameters = await this.defs.rule(tx, PARAMETERS);
      const parameter = (setting: string) =>
        Number(evaluate(parameters, { setting }).outputs[0]?.['value'] ?? 0);
      const ctx = {
        periodStart: period.start,
        periodEnd: period.end,
        map,
        tardyDays: parameter('tardy-days'),
        populationHours: parameter('population-hours'),
        now: tx.now,
      };

      const from = new Date(`${period.start}T00:00:00Z`);
      const to = new Date(new Date(`${period.end}T00:00:00Z`).getTime() + 86_400_000);
      const episodes = await this.casework.episodesOverlapping(tx, from, to);
      const byChild = new Map<string, AfcarsEpisode[]>();
      for (const e of episodes) byChild.set(e.childPersonId, [...(byChild.get(e.childPersonId) ?? []), e]);
      const children = [...byChild.keys()];
      const demographics = new Map((await this.persons.demographics(tx, children)).map((d) => [d.id, d]));
      const plans = await this.casework.permanencyPlans(tx, children);
      const sources = {
        episodes,
        hearings: await this.court.heldHearingsForChildren(tx, children),
        reviews: await this.casework.reviewDates(tx, children),
        contacts: await this.casework.contacts(tx, children),
        siblings: await this.persons.siblingsOf(tx, children),
      };
      const wellbeing = new Map((await this.persons.wellbeing(tx, children)).map((w) => [w.id, w]));
      const lastInstant = new Date(to.getTime() - 1);
      const placedWithChildren = (id: string) => {
        const own = providerAt(episodes, id, lastInstant);
        return Boolean(
          own &&
          own !== 'in-care' &&
          wellbeing.get(id)?.childIds.some((c) => providerAt(episodes, c, lastInstant) === own),
        );
      };
      const parentLinks = await this.persons.parentsOf(tx, children);
      const parentPeople = new Map(
        (await this.persons.demographics(tx, [...new Set(parentLinks.map((l) => l.parentId))])).map((p) => [
          p.id,
          p,
        ]),
      );
      const rights = await this.court.parentalRightsForChildren(tx, children);
      const tprPetitions = await this.court.tprPetitionsForChildren(tx, children);
      const parentFactsFor = (id: string) => ({
        parents: parentLinks
          .filter((l) => l.childId === id)
          .flatMap((l) => (parentPeople.get(l.parentId) ? [parentPeople.get(l.parentId)!] : [])),
        rights: rights.filter((x) => x.childPersonId === id),
        petitions: tprPetitions.filter((x) => x.childPersonId === id).map((x) => x.filedOn),
      });
      const adoptions = await this.casework.adoptions(tx, children);
      const guardianships = await this.casework.guardianships(tx, children);
      // Q38-1 (increment 56): the households of the foster, adoptive and guardian homes.
      const households = new Map(
        (
          await this.providers.households(tx, [
            ...episodes.flatMap((e) => e.placements.map((p) => p.providerId)),
            ...[...adoptions, ...guardianships].flatMap((x) => (x.providerId ? [x.providerId] : [])),
          ])
        ).map((h) => [h.providerId, h]),
      );
      const withHouseholds = { ...ctx, households };
      const agreements = await this.finance.agreements(tx, [
        ...children,
        ...adoptions.flatMap((a) => (a.newPersonId ? [a.newPersonId] : [])),
      ]);
      const permanencyExitFor = (id: string, eps: readonly AfcarsEpisode[]) => {
        const adoption = adoptions.find((a) => a.childPersonId === id && a.status === 'finalised');
        const ids = [id, ...(adoption?.newPersonId ? [adoption.newPersonId] : [])];
        const exitAt = eps.at(-1)?.exitAt;
        const before = exitAt ? new Date(exitAt.getTime() - 1) : lastInstant;
        const own = providerAt(episodes, id, before);
        const siblingIds = [
          ...new Set(sources.siblings.filter((s) => s.personId === id).map((s) => s.siblingId)),
        ];
        return {
          adoption: adoption ?? undefined,
          guardianship: guardianships.find((g) => g.childPersonId === id && g.status === 'finalised'),
          household: (() => {
            const home =
              adoption?.providerId ??
              guardianships.find((g) => g.childPersonId === id && g.status === 'finalised')?.providerId;
            return home ? households.get(home) : undefined;
          })(),
          exitOn: exitAt ? exitAt.toISOString().slice(0, 10) : undefined,
          agreements: agreements
            .filter((x) => ids.includes(x.childPersonId))
            .map((x) => ({ program: x.program, agreementType: x.agreementType })),
          siblings: {
            total: siblingIds.length,
            together:
              own && own !== 'in-care'
                ? siblingIds.filter((s) => providerAt(episodes, s, before) === own).length
                : 0,
          },
        };
      };
      const icwa = new Map((await this.icwa.facts(tx, children)).map((x) => [x.childPersonId, x]));

      const { definition, version } = await this.defs.currentWorkflow(tx, WORKFLOW);
      const [run] = await tx.db
        .insert(afcarsRun)
        .values({
          agencyId: actor.agencyId,
          periodStart: period.start,
          periodEnd: period.end,
          status: definition.initial,
          workflowVersion: version,
          elementSummary: [],
          meetsStandard: false,
          rulesRef: `${mapping.key}@v${mapping.version};${parameters.key}@v${parameters.version}`,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      const counted: {
        exempt: boolean;
        hasExit: boolean;
        permanencyExit: boolean;
        errors: ReturnType<typeof deriveAfcarsRecord>['errors'];
      }[] = [];
      for (const [childPersonId, childEpisodes] of byChild) {
        let iveDuringPeriod = false;
        for (const e of childEpisodes)
          if ((await this.funding.fundingFor(tx, e.removalId)) === 'title-iv-e') iveDuringPeriod = true;
        const values = deriveAfcarsRecord(
          {
            childPersonId,
            recordNumber: recordNumber(key, actor.agencyId, childPersonId),
            demographics: demographics.get(childPersonId),
            episodes: childEpisodes,
            plans: plans.filter((p) => p.childPersonId === childPersonId),
            iveDuringPeriod,
            ...historyFor(childPersonId, sources, map, to),
            icwa: icwa.get(childPersonId),
            wellbeing: wellbeing.get(childPersonId),
            placedWithChildren: placedWithChildren(childPersonId),
            parentFacts: parentFactsFor(childPersonId),
            permanencyExit: permanencyExitFor(childPersonId, childEpisodes),
          },
          withHouseholds,
        );
        if (!values.inPopulation) continue;
        counted.push({
          exempt: values.exempt,
          hasExit: childEpisodes.some((e) => e.exitAt),
          permanencyExit: values.permanencyExit,
          errors: values.errors,
        });
        await tx.db.insert(afcarsRecord).values({
          agencyId: actor.agencyId,
          runId: run!.id,
          childPersonId,
          caseId: childEpisodes.at(-1)!.caseId,
          recordNumber: recordNumber(key, actor.agencyId, childPersonId),
          elements: { ...values.elements, exempt: values.exempt },
          errors: values.errors,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        });
      }
      const summary = summarise(counted, parameter('error-threshold-percent'));
      const saved = await this.save(tx, run!, {
        recordCount: counted.length,
        elementSummary: summary,
        meetsStandard: summary.every((s) => s.withinThreshold),
      });
      await this.audit(tx, run!.id, 'reporting.afcars-generated', {
        periodStart: period.start,
        records: counted.length,
      });
      return saved;
    });
  }

  list(actor: ActorContext) {
    return this.uow.run(actor, (tx) =>
      tx.db.select().from(afcarsRun).orderBy(desc(afcarsRun.periodStart), desc(afcarsRun.createdAt)),
    );
  }

  view(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const run = await this.load(tx, id);
      const records = await tx.db
        .select()
        .from(afcarsRecord)
        .where(eq(afcarsRecord.runId, id))
        .orderBy(asc(afcarsRecord.recordNumber));
      const definition = await this.defs.workflowAt(tx, WORKFLOW, run.workflowVersion);
      const availableActions = definition.transitions
        .filter(
          (t) => t.from.includes(run.status) && !t.approval && (t.roles ?? []).some((r) => caps.includes(r)),
        )
        .map((t) => t.action);
      return { ...run, records, availableActions, elements: AFCARS_ELEMENTS };
    });
  }

  submit(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const run = await this.load(tx, id);
      const definition = await this.defs.workflowAt(tx, WORKFLOW, run.workflowVersion);
      const next = planTransition(definition, run.status, 'submit', { userId: actor.userId, roles: caps });
      const saved = await this.save(tx, run, { status: next.to, submittedBy: actor.userId });
      await this.approvals.submit(tx, {
        subjectType: AFCARS_RUN_RECORD,
        subjectId: id,
        recordType: AFCARS_RUN_RECORD,
        recordId: id,
        kind: 'reporting.afcars-run',
        title: `AFCARS file · ${run.periodEnd.slice(0, 7)}`,
        summary: `${run.recordCount} records${run.meetsStandard ? '' : '; some elements are over the error threshold'}`,
        dueAt: addHours(tx.now, 72),
      });
      await this.audit(tx, id, 'reporting.afcars-submitted', { meetsStandard: run.meetsStandard });
      return saved;
    });
  }

  private async decide(
    tx: Tx,
    request: PendingApproval,
    decision: ApprovalDecision,
    note: string | undefined,
    actor: Actor,
  ) {
    const run = await this.load(tx, request.subjectId);
    const definition = await this.defs.workflowAt(tx, WORKFLOW, run.workflowVersion);
    const action = decision === 'approve' ? 'approve' : 'return';
    const next = planTransition(definition, run.status, action, actor);
    if (action === 'approve') assertCanApprove(definition, 'approve', request.submittedBy, actor);
    await this.save(tx, run, { status: next.to, decidedBy: actor.userId, decisionNote: note ?? null });
    // Increment 166: freeze the approved file and publish the approval for the adapters.
    if (action === 'approve') await this.transmission.approved(tx, run);
    await this.audit(tx, run.id, `reporting.afcars-${action === 'approve' ? 'approved' : 'returned'}`, {
      note,
    });
  }

  private async load(tx: Tx, id: string): Promise<RunRow> {
    const [row] = await tx.db.select().from(afcarsRun).where(eq(afcarsRun.id, id));
    if (!row) throw new NotFoundError('AFCARS run not found');
    return row;
  }

  private async save(tx: Tx, current: RunRow, changes: Partial<RunRow>) {
    const [row] = await tx.db
      .update(afcarsRun)
      .set({ ...changes, version: current.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(afcarsRun.id, current.id), eq(afcarsRun.version, current.version)))
      .returning();
    if (!row) throw new ConcurrencyConflictError('Someone else changed this run. Reload it.');
    return row;
  }

  private audit(tx: Tx, runId: string, action: string, after: Record<string, unknown>) {
    return tx.audit({ action, entityType: AFCARS_RUN_RECORD, entityId: runId, after });
  }
}

/**
 * 1355.44(a)(4) and Technical Bulletin 21 (increment 57): unique, the same every time for the child,
 * not the person's identifiers, and reversible only by the agency. A keyed HMAC of agency and person
 * with the agency's secret key; the agency reverses it through its own AFCARS records (audited).
 */
export function recordNumber(key: string, agencyId: string, personId: string): string {
  return createHmac('sha256', key).update(`${agencyId}:${personId}`).digest('hex').slice(0, 20).toUpperCase();
}
