import { NotFoundError, ValidationError } from '@ccwis/contracts';
import { caseContact, serviceCase } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import {
  committing,
  type FieldCase,
  type FieldCaseSource,
  type FieldCommit,
  type FieldRecord,
  type FieldRemovalReason,
  type FieldUser,
  type FieldWarning,
  fieldContactDetails,
  HEALTH_ALERT_TYPES,
  healthAlerts,
} from '../../../common/field-work.js';
import { parseBody } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { INTAKE_READER, type IntakeReader } from '../../intake/intake.api.js';
import {
  PERSON_COORDINATES,
  PERSON_DIRECTORY,
  PERSON_HEALTH,
  PERSON_SENSITIVE_READ,
  type PersonCoordinates,
  type PersonDirectory,
  type PersonHealthReader,
} from '../../person/person.api.js';
import { CaseworkPersonCardsService } from './case-person-cards.js';
import { readableCase } from './case-read-gate.js';
import { assertFamilyWorker, loadCase, members } from './casework.store.js';
import { CaseworkViews } from './casework.views.js';
import { CaseContactNotes } from './contact-notes.js';
import { ContactBody, ReviseBody } from './contact.controller.js';
import { ContactService } from './contact.service.js';
import { ServiceFieldAssessments } from './field-assessments.js';
import { InvestigationLink } from './investigation-link.js';

/** The message when the diagram's child is not one of the case's people. */
const NOT_ON_CASE = 'Choose a child who is on the case.';

/**
 * Service cases in the CCWIS Field mobile app (CASEWORK_FIELD; technical documentation §5.1, §6.3).
 * Eligibility is the casework rule (assertFamilyWorker): the family worker of an open case; a sealed
 * or restricted case never goes offline. The case is the case page's view and the Contacts tab's
 * notes, monthly visits and settings (ContactService.caseContacts), read without a record-view
 * entry; notes go through the contact services, keeping the id the device made (C4), and
 * assessments through the assessment service (C16, field-assessments.ts).
 */
@Injectable()
export class ServiceCaseFieldWork implements FieldCaseSource {
  readonly kind = 'service' as const;

  constructor(
    private readonly uow: UnitOfWork,
    private readonly views: CaseworkViews,
    private readonly contacts: ContactService,
    private readonly notes: CaseContactNotes,
    private readonly investigations: InvestigationLink,
    private readonly assessments: ServiceFieldAssessments,
    @Inject(INTAKE_READER) private readonly intake: IntakeReader,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    private readonly personCards: CaseworkPersonCardsService,
    @Inject(PERSON_HEALTH) private readonly health: PersonHealthReader,
    @Inject(PERSON_COORDINATES) private readonly coordinates: PersonCoordinates,
  ) {}

  assignedCaseIds(actor: ActorContext): Promise<string[]> {
    return this.uow.run(actor, async (tx) => {
      const rows = await tx.db
        .select({ id: serviceCase.id, reportId: serviceCase.reportId })
        .from(serviceCase)
        .where(
          and(
            isNull(serviceCase.deletedAt),
            isNull(serviceCase.sealedAt),
            eq(serviceCase.familyWorkerId, actor.userId),
            eq(serviceCase.status, 'open'),
          ),
        );
      const restricted = await this.intake.restricted(
        tx,
        rows.flatMap((r) => (r.reportId ? [r.reportId] : [])),
      );
      return rows.filter((r) => !r.reportId || !restricted.has(r.reportId)).map((r) => r.id);
    });
  }

  caseSupervisor(actor: ActorContext, id: string): Promise<{ supervisorId: string } | null> {
    return this.uow.run(actor, async (tx) => {
      const [row] = await tx.db
        .select({ supervisorId: serviceCase.supervisorId, deletedAt: serviceCase.deletedAt })
        .from(serviceCase)
        .where(eq(serviceCase.id, id));
      return row && !row.deletedAt ? { supervisorId: row.supervisorId } : null;
    });
  }

  assignedSupervisors(actor: ActorContext): Promise<string[]> {
    return this.uow.run(actor, async (tx) => {
      const rows = await tx.db
        .select({ supervisorId: serviceCase.supervisorId })
        .from(serviceCase)
        .where(
          and(
            isNull(serviceCase.deletedAt),
            eq(serviceCase.familyWorkerId, actor.userId),
            eq(serviceCase.status, 'open'),
          ),
        );
      return rows.map((r) => r.supervisorId);
    });
  }

  assertBodyDiagram(
    actor: ActorContext,
    caseId: string,
    contactId: string,
    childPersonId: string,
    caps: readonly string[],
  ): Promise<void> {
    return this.uow.run(actor, async (tx) => {
      // The case work rule of the contact services: the family worker of an open, unsealed case.
      assertFamilyWorker(await loadCase(tx, caseId), actor.userId, caps);
      const [note] = await tx.db
        .select({ addendumOf: caseContact.addendumOf })
        .from(caseContact)
        .where(and(eq(caseContact.id, contactId), eq(caseContact.caseId, caseId)));
      if (!note || note.addendumOf) throw new NotFoundError('Contact note not found on this case.');
      if (!(await members(tx, caseId)).some((m) => m.personId === childPersonId))
        throw new ValidationError(NOT_ON_CASE, [
          { field: 'childPersonId', code: 'NOT_ON_CASE', message: NOT_ON_CASE },
        ]);
    });
  }

  offlineRefusal(
    actor: ActorContext,
    id: string,
    caps: readonly string[],
    added: boolean,
  ): Promise<FieldRemovalReason | null> {
    return this.uow.run(actor, async (tx) => {
      const [row] = await tx.db.select().from(serviceCase).where(eq(serviceCase.id, id));
      if (!row || row.deletedAt) return 'deleted';
      if (row.sealedAt) return 'sealed';
      if (row.status !== 'open') return 'closed';
      if (row.reportId && (await this.intake.restricted(tx, [row.reportId])).size) return 'restricted';
      if (row.familyWorkerId === actor.userId) return null;
      if (!added) return 'reassigned';
      try {
        await readableCase(tx, { investigations: this.investigations, intake: this.intake }, actor, id, caps);
        return null;
      } catch {
        return 'reassigned';
      }
    });
  }

  async fieldCase(
    actor: ActorContext,
    id: string,
    caps: readonly string[],
    historyFrom: Date,
  ): Promise<FieldCase> {
    const v = await this.views.view(actor, id, caps, { recordView: false });
    // MOB-BRF-03, MOB-SUM-02: the persons section's cards, under its own rules (confidential address, photo).
    const cards = new Map(
      (await this.personCards.section(actor, id, caps)).cards.map((c) => [c.personId, c]),
    );
    const people = v.members.map((m) => ({ personId: m.personId, roles: m.roles, person: m.person }));
    // C19 (MOB-GEO-02, MOB-GEO-03): where each person's current address is, when known.
    const where = await this.coordinates.forPeople(
      actor,
      people.map((p) => p.personId),
    );
    const extra = await this.uow.run(actor, async (tx) => {
      const notes = await this.contacts.caseContacts(tx, await loadCase(tx, id));
      const profiles = await this.users.profiles(tx, [v.worker?.id ?? '', v.supervisor.id].filter(Boolean));
      const danger = new Set(
        await this.persons.dangerToWorker(
          tx,
          people.map((p) => p.personId),
        ),
      );
      const purposes = await this.codes.keys(tx, 'contact-purpose');
      const forms = await this.assessments.fields(tx, v.assessments);
      // MOB-SUM-04: current allergies, medications and diagnoses, for a user who may read health. The
      // briefcase audits each disclosure when it sends the case (person.sensitive-viewed).
      const health = caps.includes(PERSON_SENSITIVE_READ)
        ? await this.health.currentOf(
            tx,
            people.map((p) => p.personId),
            HEALTH_ALERT_TYPES,
          )
        : new Map<string, { type: string; description: string }[]>();
      const healthLabels: Record<string, string> = {};
      for (const t of HEALTH_ALERT_TYPES)
        healthLabels[t] = (await this.codes.labelOf(tx, 'health-record-type', t)) ?? t;
      return { notes, profiles, danger, purposes, forms, health, healthLabels };
    });
    const user = (u: { id: string; name: string }): FieldUser => ({
      id: u.id,
      name: u.name,
      phone: extra.profiles[u.id]?.phone ?? null,
      phoneExtension: extra.profiles[u.id]?.phoneExtension ?? null,
    });
    const nameOf = (personId: string) => {
      const p = people.find((x) => x.personId === personId)?.person;
      return p ? `${p.givenName} ${p.familyName}`.trim() : null;
    };
    const warnings: FieldWarning[] = people
      .filter((p) => extra.danger.has(p.personId))
      .map((p) => ({
        kind: 'safety',
        label: 'Danger to worker',
        detail: nameOf(p.personId),
        personId: p.personId,
      }));
    const timers = v.timers.map((t) => ({ key: t.key, label: t.label, dueAt: t.dueAt, overdue: t.overdue }));
    const next = [...timers].sort((a, b) => a.dueAt.localeCompare(b.dueAt))[0];
    return {
      kind: 'service',
      id: v.id,
      caseNumber: v.caseNumber,
      caseLabel: v.caseLabel,
      status: v.status,
      statusLabel: v.statusLabel,
      pathway: null,
      worker: v.worker ? user(v.worker) : null,
      supervisor: user(v.supervisor),
      startedAt: v.openedAt,
      nextDue: next ? { label: next.label, dueAt: next.dueAt } : null,
      people: people.map((p) => ({
        ...p,
        ...fieldContactDetails(cards.get(p.personId), where.get(p.personId)),
        alerts: [
          ...warnings.filter((w) => w.personId === p.personId),
          ...healthAlerts(p.personId, extra.health.get(p.personId), extra.healthLabels),
        ],
      })),
      contacts: extra.notes.contacts.filter((n) => new Date(n.occurredAt) >= historyFrom),
      contactSettings: extra.notes.settings,
      contactPurposes: extra.purposes,
      timers,
      intakeSummary: v.intakeSummary
        ? {
            reportNumber: v.intakeSummary.reportNumber,
            receivedAt: v.intakeSummary.receivedAt,
            narrative: v.intakeSummary.narrative,
            allegations: [],
            responseLabel: null,
          }
        : null,
      relatedReports: v.relatedCases.map((r) => ({
        id: r.reportId,
        reportNumber: r.reportNumber,
        receivedAt: r.receivedAt,
        decision: r.decision,
        caseNumber: null,
        people: [],
      })),
      warnings,
      visits: extra.notes.visits,
      ...extra.forms,
    };
  }

  async recordContact(
    actor: ActorContext,
    caseId: string,
    payload: unknown,
    caps: readonly string[],
    contactId: string,
    commit: FieldCommit,
  ): Promise<FieldRecord> {
    const saved = this.saving(actor, contactId, commit);
    await this.contacts.record(saved.actor, caseId, parseBody(ContactBody, payload), caps, contactId);
    return saved.record();
  }

  async updateContact(
    actor: ActorContext,
    caseId: string,
    contactId: string,
    payload: unknown,
    expectedVersion: number,
    caps: readonly string[],
    commit: FieldCommit,
  ): Promise<FieldRecord> {
    const saved = this.saving(actor, contactId, commit);
    await this.notes.update(
      saved.actor,
      caseId,
      contactId,
      parseBody(ContactBody, payload),
      expectedVersion,
      caps,
    );
    return saved.record();
  }

  async reviseContact(
    actor: ActorContext,
    caseId: string,
    contactId: string,
    payload: unknown,
    caps: readonly string[],
    commit: FieldCommit,
  ): Promise<FieldRecord> {
    const saved = this.saving(actor, contactId, commit);
    const done = await this.contacts.revise(
      saved.actor,
      caseId,
      contactId,
      parseBody(ReviseBody, payload).narrative,
      caps,
    );
    return { ...saved.record(), mode: done.mode };
  }

  saveAssessment(
    actor: ActorContext,
    caseId: string,
    assessmentId: string,
    payload: unknown,
    baseVersion: number | null,
    caps: readonly string[],
    commit: FieldCommit,
  ): Promise<FieldRecord> {
    return this.assessments.save(actor, caseId, assessmentId, payload, baseVersion, caps, commit);
  }

  submitAssessment(
    actor: ActorContext,
    caseId: string,
    assessmentId: string,
    payload: unknown,
    caps: readonly string[],
    commit: FieldCommit,
  ): Promise<FieldRecord> {
    return this.assessments.submit(actor, caseId, assessmentId, payload, caps, commit);
  }

  /**
   * The actor for the change, whose in-transaction step reads the saved note (id, version, contact
   * number) and hands it to `commit`, and the record that step read.
   */
  private saving(actor: ActorContext, contactId: string, commit: FieldCommit) {
    let saved: FieldRecord | null = null;
    return {
      actor: committing(actor, async (tx) => {
        saved = await this.read(tx, contactId);
        await commit(tx, saved);
      }),
      record: (): FieldRecord => {
        if (!saved) throw new Error(`Contact ${contactId} was not saved`);
        return saved;
      },
    };
  }

  private async read(tx: Tx, contactId: string): Promise<FieldRecord> {
    const [row] = await tx.db
      .select({ id: caseContact.id, version: caseContact.version, contactNumber: caseContact.contactNumber })
      .from(caseContact)
      .where(eq(caseContact.id, contactId));
    if (!row) throw new Error(`Contact ${contactId} was not saved`);
    return {
      id: row.id,
      version: row.version,
      ...(row.contactNumber ? { contactNumber: row.contactNumber } : {}),
    };
  }
}
