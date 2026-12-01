import { serviceCase } from '@ccwis/db';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import {
  USER_DEACTIVATION,
  USER_DIRECTORY,
  type UserDeactivationBinding,
  type UserDirectory,
} from '../../authz/authz.api.js';
import {
  CASE_ASSIGNMENTS,
  type CaseAssignments,
  DEFINITION_READER,
  type DefinitionReader,
} from '../../workflow/workflow.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { trackAssignment } from './case-assignment-hooks.js';
import { saveCase, type ServiceCaseRow } from './casework.store.js';

const OPEN = ['to-be-assigned', 'open', 'closure-requested'];
const END_REASON = 'user-deactivated';
/** The capability a supervisor needs to take a case (Assign Case). */
const SUPERVISES = 'casework.case.assign';

/**
 * Increment 190 (KIN-32; CJAMS Kinship Navigator document "Case Assignment": "In the case that a
 * supervisor and caseworker have left the DSS then the case will be assigned to the next available
 * supervisor"; "User Deactivation": a deactivated user with an open worker assignment, "the system
 * will default to the supervisor and end the caseworker assignment"). On deactivation in the
 * product, each open service case of the user is handed on as `casework.user-deactivation` says,
 * by the assignment's responsibility. A case with no other supervisor available keeps its
 * supervisor and the audit row says so.
 */
@Injectable()
export class CaseDeactivation implements OnModuleInit {
  constructor(
    @Inject(USER_DEACTIVATION) private readonly binding: UserDeactivationBinding,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CASE_ASSIGNMENTS) private readonly assignments: CaseAssignments,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
  ) {}

  onModuleInit(): void {
    this.binding.addDeactivationListener({ userDeactivated: (tx, id) => this.userDeactivated(tx, id) });
  }

  async userDeactivated(tx: Tx, userId: string): Promise<number> {
    const held = await this.assignments.openFor(tx, userId, SERVICE_CASE_RECORD);
    const ids = [...new Set(held.map((a) => a.recordId))];
    const rows = await tx.db
      .select()
      .from(serviceCase)
      .where(
        and(
          isNull(serviceCase.deletedAt),
          inArray(serviceCase.status, OPEN),
          or(
            eq(serviceCase.familyWorkerId, userId),
            eq(serviceCase.supervisorId, userId),
            ...(ids.length ? [inArray(serviceCase.id, ids)] : []),
          ),
        ),
      );
    for (const row of rows) {
      const roles = new Set(held.filter((a) => a.recordId === row.id).map((a) => a.responsibility));
      if (row.familyWorkerId === userId) roles.add('family');
      if (row.supervisorId === userId) roles.add('supervisor');
      await this.handOn(tx, row, userId, [...roles]);
    }
    return rows.length;
  }

  private async handOn(tx: Tx, row: ServiceCaseRow, userId: string, responsibilities: string[]) {
    const changes: Partial<ServiceCaseRow> = {};
    const outcome: Record<string, string> = {};
    for (const responsibility of responsibilities) {
      const rule = (await this.defs.decide(tx, 'casework.user-deactivation', { responsibility })).outputs[0];
      const action = String(rule?.['action'] ?? 'end');
      await this.assignments.endFor(tx, { recordId: row.id, userId, responsibility, endReason: END_REASON });
      if (action === 'to-supervisor' && row.familyWorkerId === userId) changes.familyWorkerId = null;
      if (action === 'next-supervisor' && row.supervisorId === userId) {
        const next = await this.nextSupervisor(tx, userId, String(rule?.['pool'] ?? ''));
        if (next) {
          changes.supervisorId = next;
          await trackAssignment(this.assignments, tx, row.id, next, 'supervisor');
        }
        outcome[responsibility] = next ? `next-supervisor:${next}` : 'no-supervisor-available';
        continue;
      }
      outcome[responsibility] = action;
    }
    // The case now sits with its supervisor until a family worker is assigned again.
    if (changes.familyWorkerId === null) {
      const supervisor = changes.supervisorId ?? row.supervisorId;
      if (supervisor !== userId)
        await trackAssignment(this.assignments, tx, row.id, supervisor, 'supervisor');
    }
    if (Object.keys(changes).length) await saveCase(tx, row, changes);
    await tx.audit({
      action: 'casework.case-user-deactivated',
      entityType: SERVICE_CASE_RECORD,
      entityId: row.id,
      before: { familyWorkerId: row.familyWorkerId, supervisorId: row.supervisorId },
      after: { ...changes, deactivatedUserId: userId, outcome },
    });
  }

  /** The next available supervisor: active, may assign cases, the fewest open cases, by name. */
  private async nextSupervisor(tx: Tx, leaving: string, pool: string): Promise<string | null> {
    const candidates = (await this.users.withCapability(tx, SUPERVISES)).filter((u) => u.id !== leaving);
    if (!candidates.length) return null;
    const unit = pool === 'home-unit-then-agency' ? await this.users.homeUnit(tx, leaving) : null;
    const sameUnit = unit ? candidates.filter((u) => u.homeUnitId === unit) : [];
    const from = sameUnit.length ? sameUnit : candidates;
    const loads = await this.assignments.loads(
      tx,
      from.map((u) => u.id),
    );
    const open = (id: string) => loads.get(id)?.open ?? 0;
    const sorted = [...from].sort(
      (a, b) => open(a.id) - open(b.id) || a.displayName.localeCompare(b.displayName),
    );
    return sorted[0]?.id ?? null;
  }
}
