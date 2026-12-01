import {
  ConcurrencyConflictError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '@ccwis/contracts';
import { nytdRecord, nytdRun } from '@ccwis/db';
import { evaluate } from '@ccwis/engine-rules';
import { type Actor, assertCanApprove, planTransition } from '@ccwis/engine-workflow';
import { NYTD_ELEMENTS } from '@ccwis/model';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { APP_CONFIG, type AppConfig } from '../../../infrastructure/app-config.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { CASEWORK_AFCARS_SOURCE, type CaseworkAfcarsSource } from '../../casework/casework.api.js';
import {
  PERSON_DIRECTORY,
  PERSON_RECORDS,
  type PersonDirectory,
  type PersonRecordsReader,
} from '../../person/person.api.js';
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
import { NYTD_RUN_RECORD } from '../reporting.api.js';
import { recordNumber, reportPeriod } from './afcars.service.js';
import { deriveNytdYouth, type NytdContext, type NytdYouth } from './nytd-derive.js';
import { participationOf, summariseNytd, validateNytd } from './nytd-validate.js';
import { buildNytdXml } from './nytd-xml.js';

type RunRow = typeof nytdRun.$inferSelect;
const WORKFLOW = 'reporting.nytd-run';
const MAPPING = 'reporting.nytd-mapping';
const PARAMETERS = 'reporting.nytd-parameters';
const VALIDATION = 'reporting.nytd-validation';
/** The state and local agency codes are the AFCARS ones (1356.83(g)(1), (g)(15)). */
const AGENCY = 'reporting.afcars-agency';
const DAY = 86_400_000;
const plusDays = (d: string, n: number) =>
  new Date(new Date(`${d}T00:00:00Z`).getTime() + n * DAY).toISOString().slice(0, 10);
const str = (v: unknown) => (typeof v === 'string' ? v : null);

/**
 * The NYTD file (45 CFR 1356.80–1356.86; increment 159), on the AFCARS pattern: the data lead
 * generates the period's file from the source records, works the element errors in the person
 * records, regenerates, and sends the file for approval. Transmission to ACF stays manual.
 * Federal extract: second human review required.
 */
@Injectable()
export class NytdService implements OnModuleInit {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(CASEWORK_AFCARS_SOURCE) private readonly casework: CaseworkAfcarsSource,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(PERSON_RECORDS) private readonly personRecords: PersonRecordsReader,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(APPROVAL_REGISTRY) private readonly registry: ApprovalRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      kinds: [WORKFLOW],
      decide: (tx, r, d, n, a) => this.decide(tx, r, d, n, a),
    });
  }

  generate(actor: ActorContext, periodStart: string) {
    return this.uow.run(actor, async (tx) => {
      const period = reportPeriod(periodStart);
      const earlier = await tx.db
        .select()
        .from(nytdRun)
        .where(
          and(
            eq(nytdRun.periodStart, period.start),
            inArray(nytdRun.status, ['generated', 'returned', 'submitted', 'approved']),
          ),
        );
      if (earlier.some((r) => r.status === 'submitted'))
        throw new InvalidTransitionError('A file for this period is waiting for approval.');
      for (const r of earlier) await this.save(tx, r, { status: 'superseded' });

      // 1356.83(g)(3): the record number is the youth's AFCARS record number.
      const key = this.config.AFCARS_RECORD_KEY;
      if (!key) throw new ValidationError('The record number key (AFCARS_RECORD_KEY) is not configured.', []);
      const mapping = await this.defs.rule(tx, MAPPING);
      const parameters = await this.defs.rule(tx, PARAMETERS);
      const validation = await this.defs.rule(tx, VALIDATION);
      const parameter = (setting: string) =>
        Number(evaluate(parameters, { setting }).outputs[0]?.['value'] ?? 0);
      const agency = async (setting: string) =>
        String((await this.defs.decide(tx, AGENCY, { setting })).outputs[0]?.['value'] ?? '').trim();
      const ctx: NytdContext = {
        periodStart: period.start,
        periodEnd: period.end,
        map: (element, code) => {
          const out = evaluate(mapping, { element, code }).outputs[0];
          return out ? String(out['value']) : null;
        },
        parameter,
        agencyCode: await agency('agency-code'),
        localAgency: await agency('local-agency'),
      };

      const youth = await this.sources(tx, period, parameter('survey-window-days'));
      const { definition, version } = await this.defs.currentWorkflow(tx, WORKFLOW);
      const [run] = await tx.db
        .insert(nytdRun)
        .values({
          agencyId: actor.agencyId,
          periodStart: period.start,
          periodEnd: period.end,
          dueOn: plusDays(period.end, parameter('due-days')),
          status: definition.initial,
          workflowVersion: version,
          populationCounts: {},
          elementSummary: [],
          participation: [],
          meetsStandard: false,
          rulesRef: [mapping, parameters, validation].map((t) => `${t.key}@v${t.version}`).join(';'),
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      const counted: Parameters<typeof summariseNytd>[0][number][] = [];
      for (const y of youth) {
        const number = recordNumber(key, actor.agencyId, y.personId);
        const derived = deriveNytdYouth(y, ctx, number);
        if (!derived) continue;
        const errors = validateNytd(derived, validation);
        counted.push({ youth: derived, errors });
        await tx.db.insert(nytdRecord).values({
          agencyId: actor.agencyId,
          runId: run!.id,
          personId: y.personId,
          caseId: y.caseId,
          recordNumber: number,
          populations: [...derived.populations],
          elements: derived.elements,
          errors,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        });
      }
      const summary = summariseNytd(counted, parameter('error-free-percent'));
      const participation = participationOf(counted, {
        inCare: parameter('participation-in-care-percent'),
        discharged: parameter('participation-discharged-percent'),
      });
      const count = (p: string) => counted.filter((c) => c.youth.populations.includes(p as never)).length;
      const saved = await this.save(tx, run!, {
        recordCount: counted.length,
        populationCounts: {
          served: count('served'),
          baseline: count('baseline'),
          followup: count('followup'),
        },
        elementSummary: summary,
        participation,
        meetsStandard: summary.every((s) => s.withinThreshold) && participation.every((p) => p.met),
      });
      await this.audit(tx, run!.id, 'reporting.nytd-generated', {
        periodStart: period.start,
        records: counted.length,
      });
      return saved;
    });
  }

  /** Everyone who may be in a population: IL services, survey records, youth in care in the period. */
  private async sources(
    tx: Tx,
    period: { start: string; end: string },
    windowDays: number,
  ): Promise<(NytdYouth & { caseId: string | null })[]> {
    const from = new Date(`${period.start}T00:00:00Z`);
    const to = new Date(`${plusDays(period.end, windowDays + 1)}T00:00:00Z`);
    const episodes = await this.casework.episodesOverlapping(tx, from, to);
    const records = await this.personRecords.recordsOfKinds(tx, ['nytd-service', 'nytd']);
    const ids = [...new Set([...records.map((r) => r.personId), ...episodes.map((e) => e.childPersonId)])];
    const demographics = new Map((await this.persons.demographics(tx, ids)).map((d) => [d.id, d]));
    const wellbeing = new Map((await this.persons.wellbeing(tx, ids)).map((w) => [w.id, w]));
    return ids.map((personId) => {
      const own = records.filter((r) => r.personId === personId);
      const eps = episodes.filter((e) => e.childPersonId === personId);
      return {
        personId,
        caseId: eps.at(-1)?.caseId ?? null,
        demographics: demographics.get(personId),
        wellbeing: wellbeing.get(personId),
        episodes: eps,
        services: own
          .filter((r) => r.kind === 'nytd-service')
          .flatMap((r) => {
            const providedOn = str(r.answers['providedOn']);
            return providedOn
              ? [
                  {
                    providedOn,
                    category: str(r.answers['category']) ?? '',
                    source: str(r.answers['source']) ?? '',
                    adjudicatedDelinquent: str(r.answers['adjudicatedDelinquent']),
                  },
                ]
              : [];
          }),
        surveys: own
          .filter((r) => r.kind === 'nytd')
          .flatMap((r) => {
            const surveyedOn = str(r.answers['surveyedOn']);
            return surveyedOn ? [{ surveyedOn, answers: r.answers }] : [];
          }),
      };
    });
  }

  list(actor: ActorContext) {
    return this.uow.run(actor, (tx) =>
      tx.db.select().from(nytdRun).orderBy(desc(nytdRun.periodStart), desc(nytdRun.createdAt)),
    );
  }

  view(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const run = await this.load(tx, id);
      const records = await tx.db
        .select()
        .from(nytdRecord)
        .where(eq(nytdRecord.runId, id))
        .orderBy(asc(nytdRecord.recordNumber));
      const definition = await this.defs.workflowAt(tx, WORKFLOW, run.workflowVersion);
      const availableActions = definition.transitions
        .filter(
          (t) => t.from.includes(run.status) && !t.approval && (t.roles ?? []).some((r) => caps.includes(r)),
        )
        .map((t) => t.action);
      return { ...run, records, availableActions, elements: NYTD_ELEMENTS };
    });
  }

  /** The file as XML (structure from 1356.83(g); to be validated against ACF's XSD, Q159-1). */
  xml(actor: ActorContext, id: string) {
    return this.uow.run(actor, async (tx) => {
      const run = await this.load(tx, id);
      const agencyCode = String(
        (await this.defs.decide(tx, AGENCY, { setting: 'agency-code' })).outputs[0]?.['value'] ?? '',
      ).trim();
      if (!/^\d{2}$/.test(agencyCode)) {
        const message =
          "Set the state's 2-digit FIPS code first (1356.83(g)(1)), in reporting.afcars-agency (agency-code).";
        throw new ValidationError(message, [{ field: 'agency', code: 'INVALID', message }]);
      }
      const records = await tx.db
        .select()
        .from(nytdRecord)
        .where(eq(nytdRecord.runId, id))
        .orderBy(asc(nytdRecord.recordNumber));
      const xml = buildNytdXml({
        agencyCode,
        periodStart: run.periodStart,
        periodEnd: run.periodEnd,
        records: records.map((r) => ({
          recordNumber: r.recordNumber,
          populations: r.populations,
          elements: r.elements as Record<string, string | null>,
        })),
      });
      const withErrors = records.filter((r) => (r.errors as unknown[]).length).length;
      await this.audit(tx, id, 'reporting.nytd-file-exported', { records: records.length, withErrors });
      return {
        fileName: `NYTD_${agencyCode}_${run.periodEnd.slice(0, 7).replace('-', '')}.xml`,
        xml,
        recordsWithErrors: withErrors,
      };
    });
  }

  submit(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const run = await this.load(tx, id);
      const definition = await this.defs.workflowAt(tx, WORKFLOW, run.workflowVersion);
      const next = planTransition(definition, run.status, 'submit', { userId: actor.userId, roles: caps });
      const saved = await this.save(tx, run, { status: next.to, submittedBy: actor.userId });
      await this.approvals.submit(tx, {
        subjectType: NYTD_RUN_RECORD,
        subjectId: id,
        recordType: NYTD_RUN_RECORD,
        recordId: id,
        kind: WORKFLOW,
        title: `NYTD file · ${run.periodEnd.slice(0, 7)}`,
        summary: `${run.recordCount} records${run.meetsStandard ? '' : '; the file does not meet the compliance standards yet'}`,
        dueAt: addHours(tx.now, 72),
      });
      await this.audit(tx, id, 'reporting.nytd-submitted', { meetsStandard: run.meetsStandard });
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
    await this.audit(tx, run.id, `reporting.nytd-${action === 'approve' ? 'approved' : 'returned'}`, {
      note,
    });
  }

  private async load(tx: Tx, id: string): Promise<RunRow> {
    const [row] = await tx.db.select().from(nytdRun).where(eq(nytdRun.id, id));
    if (!row) throw new NotFoundError('NYTD run not found');
    return row;
  }

  private async save(tx: Tx, current: RunRow, changes: Partial<RunRow>) {
    const [row] = await tx.db
      .update(nytdRun)
      .set({ ...changes, version: current.version + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(nytdRun.id, current.id), eq(nytdRun.version, current.version)))
      .returning();
    if (!row) throw new ConcurrencyConflictError('Someone else changed this run. Reload it.');
    return row;
  }

  private audit(tx: Tx, runId: string, action: string, after: Record<string, unknown>) {
    return tx.audit({ action, entityType: NYTD_RUN_RECORD, entityId: runId, after });
  }
}
