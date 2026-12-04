import type { DecisionTable } from '@ccwis/engine-rules';
import { MOBILE_CONFLICT_RULES, MOBILE_SETTINGS } from '@ccwis/model';
import { Inject, Injectable } from '@nestjs/common';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';

/** The values the app downloads at bootstrap (API contract §5). */
export interface MobileSettings {
  readonly offlineWindowHours: number;
  readonly historyDays: number;
  readonly maxFilesBytes: number;
  /** C7: the largest single file the app may attach. */
  readonly uploadMaxBytes: number;
  readonly caseWarnCount: number;
  readonly inactivityLockSeconds: number;
  readonly backgroundLockSeconds: number;
  readonly foregroundSyncSeconds: number;
  readonly probeTimeoutSeconds: number;
  readonly backoffMinSeconds: number;
  readonly backoffMaxSeconds: number;
  readonly clockWarnSeconds: number;
  readonly batchMaxCommands: number;
  readonly batchMaxBytes: number;
  readonly requestTimeoutSeconds: number;
  readonly lowBandwidthKbps: number;
}

export interface ConflictRule {
  readonly recordType: string;
  readonly field: string;
  readonly action: string;
}

const camel = (key: string) => key.replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase());

/** The `eq` value of a rule's condition, or `*` for any. */
const conditionValue = (c: DecisionTable['rules'][number]['when'][number] | undefined) =>
  c && 'eq' in c ? String(c.eq) : '*';

/**
 * Reads `mobile.settings` and `mobile.conflict-rules` (technical documentation §5.3, C17), the
 * agency's effective versions. A tenant whose configuration has not loaded the mobile tables yet
 * gets the product defaults, so the app always receives a complete set.
 */
@Injectable()
export class MobileConfig {
  constructor(@Inject(DEFINITION_READER) private readonly defs: DefinitionReader) {}

  async settings(tx: Tx): Promise<{ settings: MobileSettings; minimumAppVersion: string }> {
    const table = await this.table(tx, MOBILE_SETTINGS);
    const values: Record<string, unknown> = {};
    for (const source of [MOBILE_SETTINGS, table])
      for (const rule of source.rules) values[conditionValue(rule.when[0])] = rule.then['value'];
    const out: Record<string, number> = {};
    for (const rule of MOBILE_SETTINGS.rules) {
      const key = conditionValue(rule.when[0]);
      if (key === 'minimum-app-version') continue;
      const v = Number(values[key]);
      out[camel(key)] = Number.isFinite(v) && v >= 0 ? v : Number(rule.then['value']);
    }
    return {
      settings: out as unknown as MobileSettings,
      minimumAppVersion: String(values['minimum-app-version'] ?? '1.0.0'),
    };
  }

  async conflictRules(tx: Tx): Promise<ConflictRule[]> {
    const table = await this.table(tx, MOBILE_CONFLICT_RULES);
    return table.rules.map((r) => ({
      recordType: conditionValue(r.when[0]),
      field: conditionValue(r.when[1]),
      action: String(r.then['action']),
    }));
  }

  private async table(tx: Tx, fallback: DecisionTable): Promise<DecisionTable> {
    return this.defs.rule(tx, fallback.key).catch(() => fallback);
  }
}
