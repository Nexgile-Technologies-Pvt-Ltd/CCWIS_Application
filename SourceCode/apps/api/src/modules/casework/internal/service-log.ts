import {
  calendarDateIn,
  ConcurrencyConflictError,
  type ErrorDetail,
  NotFoundError,
  ValidationError,
} from '@ccwis/contracts';
import { serviceLog } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { PERSON_PREFILL, type PersonPrefillReader } from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import {
  PROVIDER_DIRECTORY,
  type ProviderDirectory,
  type ProviderView,
} from '../../provider/provider.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { serviceLogsOf } from './case-closure-extras.js';
import {
  checkDates,
  fail,
  type LogInput,
  overlapping,
  SERVICE_LOG_FIELDS_TABLE,
  SERVICE_LOG_MESSAGES_TABLE,
} from './service-log.rules.js';
import { assertCanRead, assertFamilyWorker, loadCase, members } from './casework.store.js';

type LogRow = typeof serviceLog.$inferSelect;

/**
 * The service log (increment 93; increment 237: OOH-41 and B13). A service is either a vendor
 * service (paid; a provider found by name or service type, then Select) or agency provided (unpaid).
 * A new service names the client, the program name (the client's program assignment), frequency and
 * duration, and its estimated begin and end (date and time), which may not overlap the same
 * service of the same client; the date referred is set when it is added. The actual begin and end
 * and the service end reason follow with Update. Which fields each kind needs is configuration
 * (casework.service-log-fields), and so is their wording (casework.service-log-messages). Audited.
 */
@Injectable()
export class ServiceLogService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
    @Inject(PERSON_PREFILL) private readonly prefill: PersonPrefillReader,
  ) {}

  /** The B13 grid and what a new service chooses from (program names, kinds). */
  list(actor: ActorContext, caseId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadCase(tx, caseId);
      await assertCanRead(tx, row, actor, caps);
      const logs = await serviceLogsOf(tx, caseId);
      const providers = new Map<string, ProviderView | null>();
      for (const id of new Set(logs.map((l) => l.providerId).filter((x): x is string => !!x)))
        providers.set(id, await this.providers.get(tx, id).catch(() => null));
      const label = (table: string, key: string | null) =>
        key ? this.codes.labelOf(tx, table, key).then((l) => l ?? key) : Promise.resolve(null);
      const programs = await this.programs(tx, caseId);
      return {
        logs: await Promise.all(
          logs.map(async (l) => {
            const p = l.providerId ? providers.get(l.providerId) : null;
            return {
              id: l.id,
              version: l.version,
              kind: l.kind,
              service: l.service,
              serviceType: l.serviceType,
              serviceTypeLabel: await label('service-log-service-type', l.serviceType),
              providerId: l.providerId,
              providerExternalId: p?.externalId ?? null,
              providerName: p?.name ?? l.provider,
              personIds: l.personIds,
              programAssignmentId: l.programAssignmentId,
              programName: programs.find((x) => x.id === l.programAssignmentId)?.label ?? null,
              referredOn: l.referredOn,
              frequency: l.frequency,
              duration: l.duration,
              estimatedStart: l.estimatedStart?.toISOString() ?? null,
              estimatedEnd: l.estimatedEnd?.toISOString() ?? null,
              plannedStart: l.plannedStart,
              plannedEnd: l.plannedEnd,
              actualStart: l.actualStart,
              actualEnd: l.actualEnd,
              endReason: l.endReason,
              endReasonLabel: await label('service-end-reason', l.endReason),
              notes: l.notes,
            };
          }),
        ),
        programs,
      };
    });
  }

  /** New service: providers by name (part of it) or service type, for Select. */
  searchProviders(
    actor: ActorContext,
    caseId: string,
    q: { name?: string | undefined; serviceType?: string | undefined },
    caps: readonly string[],
  ) {
    return this.uow.run(actor, async (tx) => {
      await assertCanRead(tx, await loadCase(tx, caseId), actor, caps);
      if (!q.name?.trim() && !q.serviceType) return [];
      const name = q.name?.trim();
      const found = this.providers.search
        ? await this.providers.search(tx, {
            ...(name ? { providerName: name } : {}),
            ...(q.serviceType ? { serviceType: q.serviceType } : {}),
          })
        : (await this.providers.list(tx)).filter(
            (p) => !name || p.name.toLowerCase().includes(name.toLowerCase()),
          );
      return found.slice(0, 50).map((p) => ({
        id: p.id,
        externalId: p.externalId,
        name: p.name,
        type: p.type,
        address: p.address,
        phone: p.phone,
        county: p.county,
      }));
    });
  }

  add(actor: ActorContext, caseId: string, input: LogInput, caps: readonly string[]) {
    return this.work(actor, caseId, caps, async (tx) => {
      const kind = input.kind ?? 'agency';
      await this.required(tx, kind, input, 'create');
      await this.codesOf(tx, input);
      const program = await this.program(tx, caseId, input.programAssignmentId);
      const personIds = input.personIds ?? (program ? [program.personId] : []);
      if (program && !personIds.includes(program.personId))
        fail('programAssignmentId', "Choose a program assignment of the service's client.");
      await this.checkPeople(tx, caseId, personIds);
      const provider =
        kind === 'vendor' && input.providerId ? await this.provider(tx, input.providerId) : null;
      const service =
        input.service ??
        (input.serviceType
          ? await this.codes.labelOf(tx, 'service-log-service-type', input.serviceType)
          : null);
      if (!service) fail('service', 'Enter the service.');
      const estimatedStart = input.estimatedStart ? new Date(input.estimatedStart) : null;
      const estimatedEnd = input.estimatedEnd ? new Date(input.estimatedEnd) : null;
      const tz = await this.calendar.timeZone(tx);
      const plannedStart = input.plannedStart ?? (estimatedStart ? calendarDateIn(estimatedStart, tz) : null);
      if (!plannedStart) fail('estimatedStart', await this.message(tx, 'estimatedStart'));
      const values = {
        kind,
        service,
        provider: provider?.name ?? input.provider ?? null,
        providerId: provider?.id ?? null,
        serviceType: input.serviceType ?? null,
        programAssignmentId: program?.id ?? null,
        personIds,
        referredOn: await this.calendar.today(tx),
        frequency: input.frequency ?? null,
        duration: input.duration ?? null,
        estimatedStart,
        estimatedEnd,
        plannedStart,
        plannedEnd: input.plannedEnd ?? (estimatedEnd ? calendarDateIn(estimatedEnd, tz) : null),
        actualStart: input.actualStart ?? null,
        actualEnd: input.actualEnd ?? null,
        endReason: input.endReason ?? null,
        notes: input.notes ?? null,
      };
      checkDates(values);
      await this.noOverlap(tx, caseId, kind, values);
      const [row] = await tx.db
        .insert(serviceLog)
        .values({
          ...values,
          agencyId: actor.agencyId,
          caseId,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning({ id: serviceLog.id });
      await tx.audit({
        action: 'casework.service-log-added',
        entityType: SERVICE_CASE_RECORD,
        entityId: caseId,
        after: { id: row!.id, ...input, kind, referredOn: values.referredOn },
      });
      return row!.id;
    });
  }

  update(
    actor: ActorContext,
    caseId: string,
    logId: string,
    input: Partial<LogInput>,
    caps: readonly string[],
    expectedVersion?: number,
  ) {
    return this.work(actor, caseId, caps, async (tx) => {
      const [log] = await tx.db
        .select()
        .from(serviceLog)
        .where(and(eq(serviceLog.id, logId), eq(serviceLog.caseId, caseId), isNull(serviceLog.deletedAt)));
      if (!log) throw new NotFoundError('Service log not found');
      assertVersion(log.version, expectedVersion, 'service log'); // Increment 132 (F4 phase 1).
      if (input.kind && input.kind !== log.kind)
        fail('kind', 'A service cannot change between vendor and agency.');
      // Only the fields sent are checked as required, so a log from before 237 can still be closed.
      await this.required(tx, log.kind, input, 'update');
      await this.codesOf(tx, input);
      const changes: Partial<LogRow> = {};
      for (const k of [
        'service',
        'provider',
        'personIds',
        'frequency',
        'duration',
        'notes',
        'endReason',
      ] as const)
        if (input[k] !== undefined) Object.assign(changes, { [k]: input[k] });
      for (const k of ['plannedStart', 'plannedEnd', 'actualStart', 'actualEnd'] as const)
        if (input[k] !== undefined) Object.assign(changes, { [k]: input[k] });
      if (input.estimatedStart !== undefined)
        changes.estimatedStart = input.estimatedStart ? new Date(input.estimatedStart) : null;
      if (input.estimatedEnd !== undefined)
        changes.estimatedEnd = input.estimatedEnd ? new Date(input.estimatedEnd) : null;
      if (input.serviceType !== undefined) changes.serviceType = input.serviceType;
      if (input.providerId !== undefined) {
        const p = input.providerId ? await this.provider(tx, input.providerId) : null;
        changes.providerId = p?.id ?? null;
        if (p) changes.provider = p.name;
      }
      if (input.programAssignmentId !== undefined)
        changes.programAssignmentId = (await this.program(tx, caseId, input.programAssignmentId))?.id ?? null;
      const merged = { ...log, ...changes };
      if (input.personIds) await this.checkPeople(tx, caseId, input.personIds);
      if (merged.programAssignmentId) {
        const program = await this.program(tx, caseId, merged.programAssignmentId);
        if (program && !merged.personIds.includes(program.personId))
          fail('programAssignmentId', "Choose a program assignment of the service's client.");
      }
      checkDates(merged);
      if (input.estimatedStart !== undefined || input.estimatedEnd !== undefined || input.personIds)
        await this.noOverlap(tx, caseId, log.kind, { ...merged, id: logId });
      const [saved] = await tx.db
        .update(serviceLog)
        .set({ ...changes, version: log.version + 1, updatedBy: actor.userId, updatedAt: tx.now })
        .where(and(eq(serviceLog.id, logId), eq(serviceLog.version, log.version)))
        .returning({ id: serviceLog.id });
      if (!saved) throw new ConcurrencyConflictError('Someone else changed this service log. Reload it.');
      await tx.audit({
        action: 'casework.service-log-updated',
        entityType: SERVICE_CASE_RECORD,
        entityId: caseId,
        after: { logId, ...input },
      });
      return logId;
    });
  }

  /** The required fields of the kind (on create, every one; on update, those sent as blank). */
  private async required(tx: Tx, kind: string, input: Partial<LogInput>, mode: 'create' | 'update') {
    const out = (await this.defs.decide(tx, SERVICE_LOG_FIELDS_TABLE, { kind })).outputs[0];
    const fields = String(out?.['fields'] ?? '')
      .split(',')
      .map((f) => f.trim())
      .filter(Boolean);
    const problems: ErrorDetail[] = [];
    for (const f of fields) {
      const value = (input as Record<string, unknown>)[f];
      const blank = value === undefined || value === null || (typeof value === 'string' && !value.trim());
      if (!blank) continue;
      if (mode === 'update' && !(f in input)) continue;
      problems.push({ field: f, code: 'REQUIRED', message: await this.message(tx, f) });
    }
    if (problems.length) throw new ValidationError(problems.map((p) => p.message).join(' '), problems);
  }

  private async message(tx: Tx, field: string): Promise<string> {
    const out = (await this.defs.decide(tx, SERVICE_LOG_MESSAGES_TABLE, { field })).outputs[0];
    return String(out?.['message'] ?? 'This field is required.');
  }

  private codesOf(tx: Tx, input: Partial<LogInput>) {
    return assertCodes(tx, this.codes, [
      { field: 'serviceType', table: 'service-log-service-type', value: input.serviceType ?? null },
      { field: 'endReason', table: 'service-end-reason', value: input.endReason ?? null },
    ]);
  }

  private async provider(tx: Tx, id: string): Promise<ProviderView> {
    try {
      return await this.providers.get(tx, id);
    } catch {
      fail('providerId', 'Search for a provider and Select one.');
    }
  }

  /** The case's open program assignments, labelled "Program area - Sub program" (Program name). */
  private async programs(tx: Tx, caseId: string) {
    const rows = await this.prefill.openAssignments(tx, 'casework.service-case', caseId);
    return Promise.all(
      rows
        .filter((r): r is typeof r & { id: string } => typeof r.id === 'string')
        .map(async (r) => {
          const area = (await this.codes.labelOf(tx, 'program-area', r.programArea)) ?? r.programArea;
          const sub = r.subProgramArea
            ? ((await this.codes.labelOf(tx, 'sub-program-area', r.subProgramArea)) ?? r.subProgramArea)
            : null;
          return {
            id: r.id,
            personId: r.personId,
            label: sub ? `${area} - ${sub}` : area,
            startOn: r.startOn,
          };
        }),
    );
  }

  private async program(tx: Tx, caseId: string, id: string | null | undefined) {
    if (!id) return null;
    const found = (await this.programs(tx, caseId)).find((p) => p.id === id);
    if (!found) fail('programAssignmentId', 'Choose a program assignment open on this case.');
    return found;
  }

  private async noOverlap(
    tx: Tx,
    caseId: string,
    kind: string,
    l: {
      id?: string;
      personIds: readonly string[];
      serviceType: string | null;
      service: string;
      estimatedStart: Date | null;
      estimatedEnd: Date | null;
    },
  ) {
    if (!l.estimatedStart || !l.estimatedEnd) return;
    const out = (await this.defs.decide(tx, SERVICE_LOG_FIELDS_TABLE, { kind })).outputs[0];
    if (out?.['noOverlap'] !== true) return;
    const clash = overlapping(
      { ...l, start: l.estimatedStart, end: l.estimatedEnd },
      await serviceLogsOf(tx, caseId),
    );
    if (!clash) return;
    const tz = await this.calendar.timeZone(tx);
    const message = (await this.message(tx, 'overlap'))
      .replace('{service}', clash.service)
      .replace('{from}', calendarDateIn(clash.estimatedStart!, tz))
      .replace('{to}', calendarDateIn(clash.estimatedEnd!, tz));
    throw new ValidationError(message, [{ field: 'estimatedStart', code: 'OVERLAP', message }]);
  }

  private async checkPeople(tx: Tx, caseId: string, ids: readonly string[]) {
    const on = new Set((await members(tx, caseId)).map((m) => m.personId));
    if (ids.some((id) => !on.has(id))) fail('personIds', 'Choose people who are on the case.');
  }

  private work(
    actor: ActorContext,
    caseId: string,
    caps: readonly string[],
    fn: (tx: Tx) => Promise<string>,
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadCase(tx, caseId);
      assertFamilyWorker(row, actor.userId, caps);
      if (row.status !== 'open' && row.status !== 'closure-requested')
        fail('caseId', 'The case is not open.');
      return { id: await fn(tx) };
    });
  }
}
