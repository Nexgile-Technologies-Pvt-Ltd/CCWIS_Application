import { codeValue } from '@ccwis/db';
import { Controller, Get, Inject, Injectable, Param } from '@nestjs/common';
import { and, asc, desc, eq, gt, isNull, lte, or } from 'drizzle-orm';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { PERMISSIONS, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor, TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import type { CodeTableReader, CodeValueView } from '../config.api.js';

/** Effective code values for a table key, as of today in the agency time zone (DM7, PR10). */
@Injectable()
export class DbCodeTableReader implements CodeTableReader {
  constructor(@Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar) {}

  async values(tx: Tx, tableKey: string): Promise<CodeValueView[]> {
    const today = await this.calendar.today(tx);
    const rows = await tx.db
      .select()
      .from(codeValue)
      .where(
        and(
          eq(codeValue.tableKey, tableKey),
          lte(codeValue.effectiveFrom, today),
          or(isNull(codeValue.effectiveTo), gt(codeValue.effectiveTo, today)),
        ),
      )
      .orderBy(asc(codeValue.sortOrder));
    return rows.map((r) => ({
      key: r.valueKey,
      label: r.label,
      sortOrder: r.sortOrder,
      federalMapping: (r.federalMapping as Record<string, string> | null) ?? null,
    }));
  }

  async keys(tx: Tx, tableKey: string): Promise<string[]> {
    return (await this.values(tx, tableKey)).map((v) => v.key);
  }

  async labelOf(tx: Tx, tableKey: string, valueKey: string): Promise<string | null> {
    const [row] = await tx.db
      .select({ label: codeValue.label })
      .from(codeValue)
      .where(and(eq(codeValue.tableKey, tableKey), eq(codeValue.valueKey, valueKey)))
      .orderBy(desc(codeValue.effectiveFrom))
      .limit(1);
    return row?.label ?? null;
  }
}

@Controller('config/code-tables')
export class CodeTableController {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly reader: DbCodeTableReader,
  ) {}

  @Get(':key/values')
  @RequirePermission(PERMISSIONS.configCodeTableRead, 'read')
  values(@Param('key') key: string, @CurrentActor() actor: ActorContext): Promise<CodeValueView[]> {
    const tableKey = parseBody(z.string().regex(/^[a-z][a-z0-9.-]*$/), key);
    return this.uow.run(actor, (tx) => this.reader.values(tx, tableKey));
  }

  /**
   * Increment 149: values the table no longer offers, with their last label, so a stored value
   * still reads as words (for example Sex "Unknown" after the CJAMS gender list).
   */
  @Get(':key/retired')
  @RequirePermission(PERMISSIONS.configCodeTableRead, 'read')
  retired(@Param('key') key: string, @CurrentActor() actor: ActorContext) {
    const tableKey = parseBody(z.string().regex(/^[a-z][a-z0-9.-]*$/), key);
    return this.uow.run(actor, async (tx) => {
      const current = new Set(await this.reader.keys(tx, tableKey));
      const rows = await tx.db
        .select({ key: codeValue.valueKey, label: codeValue.label })
        .from(codeValue)
        .where(eq(codeValue.tableKey, tableKey))
        .orderBy(desc(codeValue.effectiveFrom));
      const out = new Map<string, string>();
      for (const r of rows) if (!current.has(r.key) && !out.has(r.key)) out.set(r.key, r.label);
      return [...out].map(([k, label]) => ({ key: k, label }));
    });
  }
}
