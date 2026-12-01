import { ForbiddenError } from '@ccwis/contracts';
import { Inject, Injectable } from '@nestjs/common';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import {
  DOCUMENT_SUBJECTS,
  type Permissions,
  SUBJECT_ACCESS,
  type SubjectAccess,
} from '../../documents/documents.api.js';
import { INTAKE_READER, type IntakeReader } from '../../intake/intake.api.js';
import {
  assertCanReadCase,
  canReadCase,
  type CaseReadFacts,
  SERVICE_CASES,
  type ServiceCases,
} from '../../casework/casework.api.js';

/**
 * Increment 139: ICWA records are keyed by the child, so the case read rule (increment 135) is
 * applied through the child's service cases. A read needs the user to read at least one of them
 * (sealed, assigned, restricted, oversight in scope, an open QA grant). Increment 141: a child on
 * no service case yet needs the user to read one of the child's intake reports or the investigations
 * they opened (the documents subject rule: assignment, data scope, restricted); a child on no record
 * at all keeps the route permission alone. Writes refuse a sealed case: the
 * case named by the write, or, when none is named, a child whose every case is sealed (the birth
 * identity after an adoption broke the link).
 */
@Injectable()
export class IcwaAccess {
  constructor(
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(INTAKE_READER) private readonly intake: IntakeReader,
    @Inject(SUBJECT_ACCESS) private readonly subjects: SubjectAccess,
  ) {}

  async assertRead(
    tx: Tx,
    childId: string,
    caps: readonly string[],
    permissions: Permissions,
  ): Promise<void> {
    const facts = await this.childCases(tx, childId);
    if (!facts.length) return this.assertReadBeforeCase(tx, childId, permissions);
    for (const f of facts) if (canReadCase(f, tx.actor, caps)) return;
    for (const f of facts)
      if (canReadCase(f, tx.actor, caps, { granted: await this.cases.hasReadGrant(tx, f.id, caps) })) return;
    // Throws the first case's reason ("sealed", "restricted", "not assigned to you").
    assertCanReadCase(facts[0]!, tx.actor, caps);
  }

  /** Increment 141: the child's reports and investigations; any one readable is enough. */
  private async assertReadBeforeCase(tx: Tx, childId: string, permissions: Permissions): Promise<void> {
    const reports = await this.intake.reportsOfPerson(tx, childId);
    if (!reports.length) return;
    const subjects = reports.flatMap((r) => [
      [DOCUMENT_SUBJECTS.report, r.reportId] as const,
      ...(r.investigationId ? [[DOCUMENT_SUBJECTS.investigation, r.investigationId] as const] : []),
    ]);
    for (const [type, id] of subjects) if (await this.subjects.canRead(tx, type, id, permissions)) return;
    throw new ForbiddenError("You may not read this child's records.");
  }

  async assertWritable(tx: Tx, childId: string, caseId?: string | null): Promise<void> {
    if (caseId) {
      const named = (await this.cases.readFacts(tx, [caseId])).get(caseId);
      if (named?.sealed) throw new ForbiddenError('This case is sealed.');
      return;
    }
    const facts = await this.childCases(tx, childId);
    if (facts.length && facts.every((f) => f.sealed)) throw new ForbiddenError('This case is sealed.');
  }

  private async childCases(tx: Tx, childId: string): Promise<CaseReadFacts[]> {
    const ids = await this.cases.casesOfPerson(tx, childId);
    return ids.length ? [...(await this.cases.readFacts(tx, ids)).values()] : [];
  }
}
