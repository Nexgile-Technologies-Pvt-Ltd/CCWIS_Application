import { InvalidTransitionError, ValidationError } from '@ccwis/contracts';
import { caseMember, serviceCase } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { inScope } from '../../../common/access-scope.js';
import type { AssignCandidate } from '../../../common/assign-candidates.js';
import type { ActorContext, Tx } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { ORG_UNITS, type OrgUnitReader } from '../../platform/platform.api.js';
import {
  CASE_ASSIGNMENTS,
  type CaseAssignments,
  DEFINITION_READER,
  type DefinitionReader,
  TIMERS,
  type Timers,
} from '../../workflow/workflow.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import type { AdoptionRow } from './adoption-checks.js';
import { BreakLinkView } from './break-link-view.js';
import { members, saveCase, type ServiceCaseRow } from './casework.store.js';
import { RemovalListeners } from './removal-listeners.js';
import { ServiceCaseService } from './service-case.service.js';

/** The worker key: who may hold the adoption case (the Route case grid). */
const WORKER_KEY = 'casework.case.use';
/** `finance.subsidy-parameters` `end-age`: the adoption case ends when the adoption subsidy does. */
const PARAMETERS = 'finance.subsidy-parameters';
const DEFAULT_END_AGE = 18;

export interface CreateCaseInput {
  readonly workerId: string;
  readonly givenName?: string | undefined;
  readonly familyName?: string | undefined;
}

/** ADP4-35: the day the child turns `age` (29 February → 1 March in a common year). */
export function birthdayAt(birthDate: string, age: number): string {
  const [y, m, d] = birthDate.split('-').map(Number) as [number, number, number];
  const at = new Date(Date.UTC(y + age, m - 1, d));
  return at.toISOString().slice(0, 10);
}

/**
 * Increment 283 (ADP4-29…ADP4-31, ADP4-34…ADP4-38; decision Q2): after the supervisor approved break
 * the link, the family worker creates the adoption case: routes it to a case worker (the Route case
 * grid, themselves included) and confirms. Then, in one transaction:
 * - a new person under the adoptive name with the child's demographics, no identifiers (no SSN),
 *   "legally adopted" = Yes with the finalisation date as the prior adoption date (ADP4-37);
 * - the birth identity and its case memberships are sealed, and the foster care case too when no
 *   other child remains (Q29-2);
 * - the adoption case (program adoption) opens for the new person with ONE role, child (D20), assigned
 *   to the chosen worker; it starts on the finalisation date and ends on the child's 18th birthday;
 * - the adoption link listeners run now, at creation: the adoption subsidy agreement moves with its
 *   data (D11; finance), the IV-E adoption eligibility opens (eligibility).
 */
@Injectable()
export class AdoptionCaseCreation {
  constructor(
    private readonly cases: ServiceCaseService,
    private readonly listeners: RemovalListeners,
    private readonly view: BreakLinkView,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(CASE_ASSIGNMENTS) private readonly assignments: CaseAssignments,
    @Inject(ORG_UNITS) private readonly units: OrgUnitReader,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(TIMERS) private readonly timers: Timers,
  ) {}

  /** ADP4-30: the Route case grid: case workers in the worker's area, the worker first. */
  async candidates(tx: Tx, actor: ActorContext): Promise<AssignCandidate[]> {
    const users = (await this.users.withCapability(tx, WORKER_KEY)).filter(
      (u) => u.id === actor.userId || inScope(actor.access, WORKER_KEY, u.homeUnitId),
    );
    const loads = await this.assignments.loads(
      tx,
      users.map((u) => u.id),
    );
    const names = new Map((await this.units.all(tx)).map((u) => [u.id, u.name]));
    return users
      .map((u) => ({
        id: u.id,
        displayName: u.displayName,
        workerType: (u.roles ?? []).join(', '),
        unit: u.unit ?? (u.homeUnitId ? (names.get(u.homeUnitId) ?? null) : null),
        homeUnitId: u.homeUnitId ?? null,
        caseLoad: loads.get(u.id)?.open ?? 0,
        totalCases: loads.get(u.id)?.total ?? 0,
        available: true,
        zipCode: null,
      }))
      .sort((a, b) => a.displayName.localeCompare(b.displayName));
  }

  async create(
    tx: Tx,
    actor: ActorContext,
    row: AdoptionRow,
    foster: ServiceCaseRow,
    input: CreateCaseInput,
  ) {
    if (row.breakStatus !== 'approved')
      throw new InvalidTransitionError('Create the adoption case once break the link is approved.');
    if (row.adoptionCaseId) throw new InvalidTransitionError('The adoption case has already been created.');
    if (!(await this.candidates(tx, actor)).some((c) => c.id === input.workerId)) {
      const message = 'Choose a case worker from the list.';
      throw new ValidationError(message, [{ field: 'workerId', code: 'NOT_A_CANDIDATE', message }]);
    }
    const suggested = await this.view.newName(tx, row);
    const name = {
      givenName: input.givenName?.trim() || suggested.givenName,
      familyName: input.familyName?.trim() || suggested.familyName,
    };
    if (!name.givenName || !name.familyName) {
      const message = "Enter the child's adoptive name.";
      throw new ValidationError(message, [{ field: 'familyName', code: 'REQUIRED', message }]);
    }
    const { details } = await this.view.facts(tx, row);
    const startOn = details.finalizationOn;
    const [child] = await this.persons.summaries(tx, [row.childPersonId]);
    const newPersonId = await this.persons.succeed(tx, row.childPersonId, {
      ...name,
      priorAdoptionOn: startOn,
    });
    const sealed = await this.seal(tx, row, foster);
    const opened = await this.cases.open(tx, {
      reportId: null,
      caseType: 'adoption',
      supervisorId: foster.supervisorId,
      workerId: input.workerId,
      participants: [{ personId: newPersonId, roles: ['child'] }],
    });
    const plannedEndOn = child?.birthDate ? birthdayAt(child.birthDate, await this.endAge(tx)) : null;
    const [created] = await tx.db.select().from(serviceCase).where(eq(serviceCase.id, opened.id));
    if (created)
      await saveCase(tx, created, { ...(startOn ? { serviceStartOn: startOn } : {}), plannedEndOn });
    await this.listeners.linkBroken(tx, {
      fromCaseId: row.caseId,
      fromChildPersonId: row.childPersonId,
      toCaseId: opened.id,
      toChildPersonId: newPersonId,
    });
    // Only the sealed record names the new case; the adoption case does not point back.
    await tx.audit({
      action: 'casework.link-broken',
      entityType: SERVICE_CASE_RECORD,
      entityId: row.caseId,
      after: { adoptionId: row.id, adoptionCaseId: opened.id, sealed, workerId: input.workerId },
    });
    return { newPersonId, adoptionCaseId: opened.id, caseNumber: opened.caseNumber, name };
  }

  /**
   * Q29-2: the birth identity leaves every case it is on; the foster care case is sealed when no other
   * child remains on it (a sibling still in care keeps the case working). Returns whether it was.
   */
  private async seal(tx: Tx, row: AdoptionRow, foster: ServiceCaseRow): Promise<boolean> {
    await tx.db
      .update(caseMember)
      .set({ sealedAt: tx.now, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(caseMember.personId, row.childPersonId), isNull(caseMember.sealedAt)));
    const othersRemain = (await members(tx, row.caseId)).some((m) => m.roles.includes('child'));
    if (othersRemain) return false;
    await tx.db
      .update(serviceCase)
      .set({
        sealedAt: tx.now,
        version: foster.version + 1,
        updatedBy: tx.actor.userId,
        updatedAt: tx.now,
      })
      .where(eq(serviceCase.id, row.caseId));
    await this.timers.cancelAll(tx, row.caseId);
    return true;
  }

  private async endAge(tx: Tx): Promise<number> {
    const out = await this.defs.decide(tx, PARAMETERS, { setting: 'end-age' }).catch(() => null);
    const value = out?.outputs[0]?.['value'];
    return typeof value === 'number' && value > 0 ? value : DEFAULT_END_AGE;
  }
}
