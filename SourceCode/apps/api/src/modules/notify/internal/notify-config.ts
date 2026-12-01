import { NotFoundError } from '@ccwis/contracts';
import type { NotificationTemplate, TypeSettings } from '@ccwis/engine-notify';
import type { Scalar } from '@ccwis/engine-rules';
import { Inject, Injectable } from '@nestjs/common';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { NOTIFY_TABLES } from '../notify.api.js';

/** Product defaults when an agency has not loaded the notification tables (they are configuration). */
const SETTING_DEFAULTS: Record<string, Scalar> = {
  'email-enabled': true,
  'digest-allowed': true,
  'quiet-hours-allowed': true,
  'digest-hour': 7,
  'notify-actor': false,
};

export interface TemplatePair {
  readonly inApp: NotificationTemplate;
  readonly email: NotificationTemplate;
  readonly ref: string;
}

/** Reads the notification configuration (decision tables and code tables; PR5). */
@Injectable()
export class NotifyConfig {
  constructor(
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
  ) {}

  /** Matching rows of a table, or none when the agency has not configured it. */
  async rows(tx: Tx, key: string, facts: Readonly<Record<string, Scalar>>) {
    try {
      const r = await this.defs.decide(tx, key, facts);
      return { rows: r.outputs, ref: `${r.tableKey}@v${r.tableVersion}` };
    } catch (err) {
      if (err instanceof NotFoundError) return { rows: [], ref: `${key}@none` };
      throw err;
    }
  }

  async setting(tx: Tx, setting: string): Promise<Scalar> {
    const { rows } = await this.rows(tx, NOTIFY_TABLES.settings, { setting });
    return rows[0]?.['value'] ?? SETTING_DEFAULTS[setting] ?? null;
  }

  async typeSettings(tx: Tx, type: string): Promise<TypeSettings> {
    const { rows } = await this.rows(tx, NOTIFY_TABLES.typeSettings, { type });
    const email = String(rows[0]?.['email'] ?? 'off');
    return {
      mandatory: rows[0]?.['mandatory'] === true,
      email: email === 'immediate' || email === 'daily' ? email : 'off',
    };
  }

  /** The in-app and e-mail templates of a key, versioned by the templates table. */
  async template(tx: Tx, key: string): Promise<TemplatePair | null> {
    const { rows, ref } = await this.rows(tx, NOTIFY_TABLES.templates, { template: key });
    const row = rows[0];
    if (!row) return null;
    const version = Number(ref.split('@v')[1] ?? 0);
    const text = (field: string) => String(row[field] ?? '');
    return {
      inApp: { key, version, channels: ['in-app'], subject: text('subject'), body: text('body') },
      email: { key, version, channels: ['email'], subject: text('emailSubject'), body: text('emailBody') },
      ref,
    };
  }

  async typeLabel(tx: Tx, type: string): Promise<string> {
    return (await this.codes.labelOf(tx, NOTIFY_TABLES.types, type).catch(() => null)) ?? type;
  }
}
