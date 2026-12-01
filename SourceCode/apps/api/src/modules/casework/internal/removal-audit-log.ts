import { placement } from '@ccwis/db';
import { Controller, Get, Inject, Injectable, Param, ParseUUIDPipe } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { ROW_HISTORY, type RowHistory } from '../../audit/audit.api.js';
import {
  capabilitiesOf,
  RequirePermission,
  USER_DIRECTORY,
  type UserDirectory,
} from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { assertCanRead, loadCase } from './casework.store.js';
import { loadRemoval } from './removal.store.js';

/** Columns that are bookkeeping, not what the worker changed. */
const HIDDEN = new Set([
  'id',
  'agency_id',
  'case_id',
  'version',
  'created_at',
  'created_by',
  'updated_at',
  'updated_by',
  'deleted_at',
  'deleted_by',
  'workflow_version',
  'episode_id',
]);
const RECORD: Record<string, string> = {
  'casework.removal_episode': 'Removal',
  'casework.placement': 'Placement',
};

/** `removed_at` → "Removed at". */
const label = (column: string) =>
  column.charAt(0).toUpperCase() + column.slice(1).replace(/_/g, ' ').replace(/ id$/, '');
const text = (v: unknown): string =>
  v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);

/**
 * Increment 189 (OOH-6; img15, BR-REMOVE-001): the CJAMS Child Removal "Audit Log" sub-tab. A
 * read-only list of the captured changes (audit.row_change, increment 136) of the removal and its
 * placements: when, who, which record, and each changed field from and to. Readers of the case read it.
 */
@Injectable()
export class RemovalAuditLog {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(ROW_HISTORY) private readonly history: RowHistory,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
  ) {}

  log(actor: ActorContext, removalId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const removal = await loadRemoval(tx, removalId);
      await assertCanRead(tx, await loadCase(tx, removal.caseId), actor, caps);
      const placements = await tx.db
        .select({ id: placement.id })
        .from(placement)
        .where(eq(placement.episodeId, removalId));
      const ids: Record<string, string[]> = {
        'casework.removal_episode': [removalId],
        'casework.placement': placements.map((p) => p.id),
      };
      const entries = [];
      for (const [table, rowIds] of Object.entries(ids)) {
        if (!rowIds.length) continue;
        for (const c of await this.history.changes(tx, table, rowIds)) {
          const columns = Object.keys(c.after ?? c.before ?? {}).filter((k) => !HIDDEN.has(k));
          const changes = columns.flatMap((column) => {
            const from = text(c.before?.[column]);
            const to = text(c.after?.[column]);
            return from === to ? [] : [{ field: label(column), from, to }];
          });
          if (changes.length || c.action !== 'update')
            entries.push({
              at: c.occurredAt,
              actorId: c.actorId,
              record: RECORD[table] ?? table,
              action: c.action,
              changes: c.action === 'insert' ? [] : changes,
            });
        }
      }
      entries.sort((a, b) => b.at.localeCompare(a.at));
      const names = await this.users.names(tx, [
        ...new Set(entries.flatMap((e) => (e.actorId ? [e.actorId] : []))),
      ]);
      return entries.map(({ actorId, ...e }) => ({
        ...e,
        by: actorId ? (names[actorId] ?? 'Unknown user') : 'System',
      }));
    });
  }
}

@Controller('casework')
export class RemovalAuditLogController {
  constructor(private readonly audit: RemovalAuditLog) {}

  @Get('removals/:removalId/audit-log')
  @RequirePermission('casework.case.read', 'read')
  log(
    @Param('removalId', ParseUUIDPipe) removalId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.audit.log(a, removalId, capabilitiesOf(p.permissions));
  }
}
