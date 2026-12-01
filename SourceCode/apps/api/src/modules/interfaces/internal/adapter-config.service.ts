import { ConcurrencyConflictError, NotFoundError, ValidationError, type ErrorDetail } from '@ccwis/contracts';
import { adapterConfig, exchangeMessage } from '@ccwis/db';
import {
  ADAPTER_CATALOGUE,
  type AdapterDefinition,
  adapterById,
  ENDPOINT_NAME,
  healthOf,
  IMPLEMENTED_TRANSPORTS,
  mappingVersion,
  validateSettings,
} from '@ccwis/engine-interfaces';
import { Injectable } from '@nestjs/common';
import { and, eq, max, sql } from 'drizzle-orm';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { ADAPTER_CONFIG_RECORD } from '../interfaces.api.js';

type ConfigRow = typeof adapterConfig.$inferSelect;

export interface ConfigInput {
  readonly enabled: boolean;
  readonly trigger: 'event' | 'schedule';
  readonly everyMinutes: number | null;
  readonly mappingVersion: number;
  readonly transport: string;
  readonly endpointName: string;
  readonly settings: Record<string, unknown>;
}

const configView = (c: ConfigRow) => ({
  id: c.id,
  version: c.version,
  enabled: c.enabled,
  enabledAt: c.enabledAt?.toISOString() ?? null,
  trigger: c.trigger,
  everyMinutes: c.everyMinutes,
  mappingVersion: c.mappingVersion,
  transport: c.transport,
  endpointName: c.endpointName,
  settings: c.settings,
  updatedAt: c.updatedAt.toISOString(),
});

const definitionView = (a: AdapterDefinition) => ({
  id: a.id,
  name: a.name,
  description: a.description,
  direction: a.direction,
  cite: a.cite,
  consumes: a.consumes,
  transports: a.transports,
  mappings: a.mappings,
  settings: a.settings,
  inbound: a.inbound ?? null,
});

/**
 * Per-agency adapter configuration (increment 166): metadata only (enabled, event-driven or on a
 * schedule, the pinned mapping version, the transport and a named endpoint, settings with secret
 * names). Administered with `interfaces.adapter.manage`; every change audited with before/after.
 */
@Injectable()
export class AdapterConfigService {
  constructor(private readonly uow: UnitOfWork) {}

  list(actor: ActorContext) {
    return this.uow.run(actor, async (tx) => {
      const configs = new Map((await tx.db.select().from(adapterConfig)).map((c) => [c.adapterId, c]));
      const counts = await tx.db
        .select({
          adapterId: exchangeMessage.adapterId,
          status: exchangeMessage.status,
          n: sql<number>`count(*)::int`,
          last: max(exchangeMessage.updatedAt),
        })
        .from(exchangeMessage)
        .groupBy(exchangeMessage.adapterId, exchangeMessage.status);
      return ADAPTER_CATALOGUE.map((a) => {
        const mine = counts.filter((c) => c.adapterId === a.id);
        const count = (s: string) => mine.find((c) => c.status === s)?.n ?? 0;
        const last = mine.map((c) => c.last).filter((d): d is Date => Boolean(d));
        const config = configs.get(a.id);
        const tally = {
          pending: count('pending') + count('sending'),
          retrying: count('retrying'),
          deadLettered: count('dead-lettered') + count('rejected'),
          delivered: count('delivered') + count('handed-off'),
        };
        return {
          ...definitionView(a),
          config: config ? configView(config) : null,
          health: healthOf(config?.enabled ?? false, tally),
          counts: tally,
          lastActivityAt: last.length
            ? new Date(Math.max(...last.map((d) => d.getTime()))).toISOString()
            : null,
        };
      });
    });
  }

  /** Creates or changes the agency's configuration. If-Match: the version (0 when there is none yet). */
  save(actor: ActorContext, adapterId: string, input: ConfigInput, expected: number) {
    const adapter = adapterById(adapterId);
    if (!adapter) throw new NotFoundError('There is no such adapter.');
    const issues = this.check(adapter, input);
    if (issues.length > 0) throw new ValidationError('Check the highlighted fields.', issues);
    return this.uow.run(actor, async (tx) => {
      const [current] = await tx.db
        .select()
        .from(adapterConfig)
        .where(eq(adapterConfig.adapterId, adapterId));
      assertVersion(current?.version ?? 0, expected, 'interface configuration');
      const values = {
        ...input,
        trigger: adapter.direction === 'inbound' ? 'event' : input.trigger,
        everyMinutes: input.trigger === 'schedule' ? input.everyMinutes : null,
        enabledAt: input.enabled ? (current?.enabled ? current.enabledAt : tx.now) : null,
        updatedBy: actor.userId,
        updatedAt: tx.now,
      };
      const row = current ? await this.update(tx, current, values) : await this.insert(tx, adapterId, values);
      await tx.audit({
        action: current ? 'interfaces.adapter-config-changed' : 'interfaces.adapter-config-created',
        entityType: ADAPTER_CONFIG_RECORD,
        entityId: row.id,
        before: current ? configView(current) : undefined,
        after: configView(row),
      });
      return configView(row);
    });
  }

  private check(adapter: AdapterDefinition, input: ConfigInput): ErrorDetail[] {
    const issues: ErrorDetail[] = [];
    const add = (field: string, message: string) => issues.push({ field, code: 'INVALID', message });
    if (
      !adapter.transports.includes(input.transport as never) ||
      !IMPLEMENTED_TRANSPORTS.includes(input.transport as never)
    )
      add('transport', `This adapter delivers by ${adapter.transports.join(' or ')}.`);
    if (!mappingVersion(adapter, input.mappingVersion))
      add('mappingVersion', 'There is no such mapping version.');
    if (!ENDPOINT_NAME.test(input.endpointName))
      add('endpointName', 'Use the endpoint name of the deployment: lower-case letters, digits and dashes.');
    if (input.trigger === 'schedule' && !input.everyMinutes)
      add('everyMinutes', 'Say how often the scheduled delivery runs.');
    for (const i of validateSettings(adapter.settings, input.settings)) add(`settings.${i.field}`, i.message);
    return issues;
  }

  private async update(tx: Tx, current: ConfigRow, values: Partial<ConfigRow>) {
    const [row] = await tx.db
      .update(adapterConfig)
      .set({ ...values, version: current.version + 1 })
      .where(and(eq(adapterConfig.id, current.id), eq(adapterConfig.version, current.version)))
      .returning();
    if (!row) throw new ConcurrencyConflictError('Someone else changed this configuration. Reload it.');
    return row;
  }

  private async insert(tx: Tx, adapterId: string, values: ConfigInput & Partial<ConfigRow>) {
    const [row] = await tx.db
      .insert(adapterConfig)
      .values({
        ...values,
        agencyId: tx.actor.agencyId,
        adapterId,
        version: 1,
        createdBy: tx.actor.userId,
        updatedBy: tx.actor.userId,
      })
      .returning();
    if (!row) throw new Error('Insert returned nothing');
    return row;
  }
}
