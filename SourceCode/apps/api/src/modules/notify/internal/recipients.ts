import { type AudienceTerm, parseAudience } from '@ccwis/engine-notify';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ActorAccess } from '../../../common/access-scope.js';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import {
  ACCESS_RESOLVER,
  type AccessResolver,
  type RecipientAccess,
  USER_DIRECTORY,
  type UserDirectory,
} from '../../authz/authz.api.js';
import { SUBJECT_ACCESS, type SubjectAccess } from '../../documents/documents.api.js';
import {
  CASE_ASSIGNMENTS,
  type CaseAssignments,
  RECORD_FACTS,
  type RecordFacts,
} from '../../workflow/workflow.api.js';
import { type NotifyRequest, subjectTypeOf } from '../notify.api.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Audiences tied to the record itself; the others reach people by role and need a read rule. */
const DIRECT = new Set<AudienceTerm['kind']>(['assignment', 'payload', 'owner']);

/** The unit at the area level above a unit (the county by default), or the unit itself. */
function areaOf(access: ActorAccess, unitId: string | null): string | null {
  for (let id = unitId; id; id = access.units.get(id)?.parentId ?? null)
    if (access.units.get(id)?.level === access.anchorLevel) return id;
  return unitId;
}

/**
 * Resolves a notification's audience to the users who may receive it (increment 162):
 *
 * 1. each alternative of the audience in turn, until one yields anyone;
 * 2. `@area`: only users whose home unit is in the record's area (BR-NOTIF-008);
 * 3. the actor is left out unless the agency says otherwise;
 * 4. every recipient must pass the record's own read rule, run as that recipient — restricted,
 *    sealed, assignment and data scope, as documents and search apply them (increments 134–141).
 *    A record type without a read rule reaches only the people tied to it (assignment, the event's
 *    users, the timer's owner), never a role.
 */
@Injectable()
export class RecipientResolver {
  private readonly logger = new Logger('Notify');

  constructor(
    @Inject(ACCESS_RESOLVER) private readonly access: AccessResolver,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(SUBJECT_ACCESS) private readonly subjects: SubjectAccess,
    @Inject(CASE_ASSIGNMENTS) private readonly assignments: CaseAssignments,
    @Inject(RECORD_FACTS) private readonly facts: RecordFacts,
  ) {}

  async resolve(tx: Tx, req: NotifyRequest, notifyActor: boolean): Promise<RecipientAccess[]> {
    for (const term of parseAudience(req.audience)) {
      let ids = [...new Set(await this.candidates(tx, req, term))];
      if (!notifyActor) ids = ids.filter((id) => id !== tx.actor.userId);
      const accesses = await this.access.forUsers(tx, ids);
      let people = ids.map((id) => accesses.get(id)).filter((a): a is RecipientAccess => !!a);
      if (term.area) people = await this.inArea(tx, req, people);
      people = await this.mayRead(tx, req, term, people);
      if (people.length) return people;
    }
    return [];
  }

  private async candidates(tx: Tx, req: NotifyRequest, term: AudienceTerm): Promise<string[]> {
    switch (term.kind) {
      case 'owner':
        return req.owner ? [req.owner] : [];
      case 'payload': {
        const v = req.payload?.[term.value];
        return typeof v === 'string' && UUID.test(v) ? [v] : [];
      }
      case 'assignment': {
        if (!req.record) return [];
        const rows = await this.assignments.list(tx, req.record.id);
        return rows
          .filter((a) => !a.endedAt && (term.value === '*' || a.responsibility === term.value))
          .map((a) => a.userId);
      }
      case 'capability':
        return (await this.users.withCapability(tx, term.value)).map((u) => u.id);
      case 'role':
        return this.access.usersWithRole(tx, term.value);
    }
  }

  private async inArea(tx: Tx, req: NotifyRequest, people: RecipientAccess[]): Promise<RecipientAccess[]> {
    if (!req.record || !people.length) return [];
    const unit = await this.facts.unitOf(tx, req.record.type, req.record.id);
    if (!unit) return [];
    const area = areaOf(people[0]!.access, unit);
    return people.filter((p) => areaOf(p.access, p.access.homeOrgUnitId) === area);
  }

  private async mayRead(
    tx: Tx,
    req: NotifyRequest,
    term: AudienceTerm,
    people: RecipientAccess[],
  ): Promise<RecipientAccess[]> {
    if (!req.record) return DIRECT.has(term.kind) ? people : [];
    const subjectType = subjectTypeOf(req.record.type);
    if (!this.subjects.handles(subjectType)) {
      if (DIRECT.has(term.kind)) return people;
      this.logger.warn(`notification ${req.type}: no read rule for ${subjectType}; role audience dropped`);
      return [];
    }
    const out: RecipientAccess[] = [];
    for (const p of people) {
      const asRecipient: Tx = {
        ...tx,
        actor: {
          agencyId: tx.actor.agencyId,
          userId: p.userId,
          correlationId: tx.actor.correlationId,
          access: p.access,
        },
      };
      if (await this.subjects.canRead(asRecipient, subjectType, req.record.id, p.permissions)) out.push(p);
    }
    return out;
  }
}
