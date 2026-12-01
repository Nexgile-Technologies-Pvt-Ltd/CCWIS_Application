import { assessment, contact, investigation } from '@ccwis/db';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, desc, eq, inArray, isNull, ne } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import {
  CASEWORK_INVESTIGATION_BINDING,
  type CaseworkInvestigationBinding,
} from '../../casework/casework.api.js';

/** Investigation states in which the investigation worker is still working the case. */
const OPEN = ['assigned', 'open', 'completion-requested'];

/** Answers casework's questions about the investigation of a report (increment 9, Q8-4 and Q8-6). */
@Injectable()
export class CaseworkLinkService implements OnModuleInit {
  constructor(
    @Inject(CASEWORK_INVESTIGATION_BINDING) private readonly binding: CaseworkInvestigationBinding,
  ) {}

  onModuleInit(): void {
    this.binding.bindInvestigation({
      unsafeChildren: (tx, reportId) => this.unsafeChildren(tx, reportId),
      openInvestigationWorkers: (tx, reportId) => this.openWorkers(tx, reportId),
      cpsRecords: (tx, reportIds) => this.cpsRecords(tx, reportIds),
    });
  }

  /** Increment 178 (Case Connect, FD 16): contacts and assessments, no narrative or answers. */
  private async cpsRecords(tx: Tx, reportIds: readonly string[]) {
    const contacts = await tx.db
      .select({
        id: contact.id,
        caseNumber: investigation.caseNumber,
        type: contact.type,
        occurredAt: contact.occurredAt,
        location: contact.location,
        completed: contact.completed,
      })
      .from(contact)
      .innerJoin(investigation, eq(investigation.id, contact.investigationId))
      .where(inArray(investigation.reportId, [...reportIds]))
      .orderBy(desc(contact.occurredAt))
      .limit(200);
    const assessments = await tx.db
      .select({
        id: assessment.id,
        caseNumber: investigation.caseNumber,
        type: assessment.type,
        result: assessment.result,
        status: assessment.status,
        submittedAt: assessment.submittedAt,
      })
      .from(assessment)
      .innerJoin(investigation, eq(investigation.id, assessment.investigationId))
      .where(and(inArray(investigation.reportId, [...reportIds]), isNull(assessment.deletedAt)))
      .orderBy(desc(assessment.createdAt))
      .limit(200);
    return {
      contacts: contacts.map((c) => ({ ...c, occurredAt: c.occurredAt.toISOString() })),
      assessments: assessments.map((a) => ({ ...a, submittedAt: a.submittedAt?.toISOString() ?? null })),
    };
  }

  private async unsafeChildren(tx: Tx, reportId: string): Promise<string[]> {
    const rows = await tx.db
      .select({ childPersonId: assessment.childPersonId, childPersonIds: assessment.childPersonIds })
      .from(assessment)
      .innerJoin(investigation, eq(investigation.id, assessment.investigationId))
      .where(
        and(
          eq(investigation.reportId, reportId),
          eq(assessment.result, 'unsafe'),
          ne(assessment.status, 'returned'),
        ),
      );
    // Increment 147: every child a SAFE-C covers.
    const ids = rows.flatMap((r) => (r.childPersonIds.length ? r.childPersonIds : [r.childPersonId]));
    return [...new Set(ids.filter((id): id is string => Boolean(id)))];
  }

  private async openWorkers(tx: Tx, reportId: string): Promise<string[]> {
    const rows = await tx.db
      .select({ workerId: investigation.workerId })
      .from(investigation)
      .where(and(eq(investigation.reportId, reportId), inArray(investigation.status, OPEN)));
    return rows.map((r) => r.workerId);
  }
}
