import { type Clock, CLOCK, ForbiddenError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { briefcaseCase } from '@ccwis/db';
import { codeTables, type FormDefinition } from '@ccwis/engine-forms';
import { Inject, Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import {
  type FieldCase,
  type FieldCaseKind,
  type FieldCaseSource,
  type FieldContactNote,
  type FieldRemovalReason,
  HEALTH_ALERT_KIND,
} from '../../../common/field-work.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf } from '../../authz/authz.api.js';
import { CASEWORK_FIELD } from '../../casework/casework.api.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { ESIGN_FIELD, type FieldSignatures } from '../../esign/esign.api.js';
import { INVESTIGATION_FIELD } from '../../investigation/investigation.api.js';
import { INBOX_READER, type InboxReader } from '../../notify/notify.api.js';
import type { Principal } from '../../platform/platform.api.js';
import {
  APPROVAL_DECIDE,
  APPROVAL_INBOX,
  type ApprovalInbox,
  DEFINITION_READER,
  type DefinitionReader,
} from '../../workflow/workflow.api.js';
import { MobileConfig, type MobileSettings } from './mobile-config.js';

/**
 * Code tables the app validates and labels with offline (API contract §6; MOB-BRF-04): the
 * contact-note tables, the people's roles and relationships, document categories, maltreatment
 * types, the injury tables of the body diagram, the assessment templates of both case types and the
 * signature identity checks. The tables the forms on the device use are added to these.
 */
export const REFERENCE_KEYS = [
  'contact-type',
  'contact-purpose',
  'contact-location',
  'contact-direction',
  'contact-source',
  'person-role',
  'case-member-role',
  'document-category',
  'participant-role',
  'relationship-type',
  'maltreatment-type',
  'injury-area',
  'injury-characteristic',
  'signature-identity-check',
  'assessment-type',
  'inhome-assessment-type',
] as const;

/** A case as the phone holds it (API contract §6 `BriefcaseCase`). */
export type BriefcaseCase = FieldCase & { readonly version: number; readonly expiresAt: string };

export interface ReferenceTable {
  readonly key: string;
  readonly version: number;
  readonly values: readonly { key: string; label: string }[];
}

/** A form definition the device holds, at its current version (MOB-BRF-04, MOB-FORM-01). */
export interface FieldForm {
  readonly key: string;
  readonly version: number;
  readonly definition: FormDefinition;
}

export interface HeldVersions {
  readonly cases: readonly { kind: FieldCaseKind; id: string; version: number }[];
  readonly contacts: readonly { id: string; version: number }[];
  readonly referenceData: readonly { key: string; version: number }[];
  readonly forms?: readonly { key: string; version: number }[] | undefined;
}

type CaseRef = { readonly kind: FieldCaseKind; readonly id: string; readonly added: boolean };

/** Stable JSON: keys sorted at every level, so the same content always gives the same version. */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object')
    return `{${Object.keys(v as object)
      .sort()
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  return JSON.stringify(v ?? null);
}

/**
 * The version the device holds for a case or a code table: a number derived from its content
 * (48 bits of its SHA-256). A case changes in more places than its own row (its notes, timers,
 * people and their alerts), and the device only stores the number and sends it back, so a content
 * version catches every change without a server-side change log (technical documentation §6.7).
 */
export function contentVersion(content: unknown): number {
  return Number.parseInt(createHash('sha256').update(stable(content)).digest('hex').slice(0, 12), 16);
}

export const RECORD_TYPE: Record<FieldCaseKind, string> = {
  cps: 'investigation.case',
  service: 'casework.service-case',
};

/**
 * The field briefcase (technical documentation §5; MOB-BRF-01..05). The server decides what is
 * eligible: every open case the worker is assigned to, plus cases they added and may still read,
 * minus cases they removed, never a restricted or sealed case. The cases come from the case modules
 * (INVESTIGATION_FIELD, CASEWORK_FIELD) with their own access checks.
 */
@Injectable()
export class Briefcase {
  private readonly sources: Readonly<Record<FieldCaseKind, FieldCaseSource>>;

  constructor(
    private readonly uow: UnitOfWork,
    private readonly config: MobileConfig,
    @Inject(INVESTIGATION_FIELD) cps: FieldCaseSource,
    @Inject(CASEWORK_FIELD) service: FieldCaseSource,
    @Inject(APPROVAL_INBOX) private readonly approvals: ApprovalInbox,
    @Inject(INBOX_READER) private readonly inbox: InboxReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(ESIGN_FIELD) private readonly signatures: FieldSignatures,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {
    this.sources = { cps, service };
  }

  source(kind: FieldCaseKind): FieldCaseSource {
    return this.sources[kind];
  }

  /** GET /mobile/briefcase (API contract §6). */
  async snapshot(actor: ActorContext, principal: Principal) {
    const caps = capabilitiesOf(principal.permissions);
    const { settings } = await this.uow.run(actor, (tx) => this.config.settings(tx));
    const now = this.clock.now();
    const refs = await this.eligible(actor, caps);
    const cases = await this.build(actor, caps, refs, settings, now);
    await this.audited(actor, cases);
    const forms = await this.uow.run(actor, (tx) => this.forms(tx, cases));
    return {
      asOf: now.toISOString(),
      cases,
      approvals: await this.approvalRows(actor, principal),
      notifications: await this.notifications(actor),
      referenceData: await this.uow.run(actor, (tx) => this.referenceData(tx, forms)),
      forms,
    };
  }

  /** POST /mobile/changes (API contract §7): what changed since the versions the device holds. */
  async changes(actor: ActorContext, principal: Principal, held: HeldVersions) {
    const caps = capabilitiesOf(principal.permissions);
    const { settings } = await this.uow.run(actor, (tx) => this.config.settings(tx));
    const now = this.clock.now();
    const entries = await this.entries(actor);
    const refs = await this.eligible(actor, caps, entries);
    const live = await this.build(actor, caps, refs, settings, now);
    const heldCases = new Map(held.cases.map((c) => [`${c.kind}:${c.id}`, c.version]));
    const cases = live.filter((c) => heldCases.get(`${c.kind}:${c.id}`) !== c.version);
    const liveKeys = new Set(live.map((c) => `${c.kind}:${c.id}`));
    const removedCases: { kind: FieldCaseKind; id: string; reason: string }[] = [];
    for (const c of held.cases) {
      if (liveKeys.has(`${c.kind}:${c.id}`) || !this.sources[c.kind]) continue;
      const entry = entries.get(`${c.kind}:${c.id}`);
      const reason: FieldRemovalReason | 'removed-by-worker' =
        entry === 'removed'
          ? 'removed-by-worker'
          : ((await this.sources[c.kind].offlineRefusal(actor, c.id, caps, entry === 'added')) ??
            'reassigned');
      removedCases.push({ kind: c.kind, id: c.id, reason });
    }
    const heldContacts = new Map(held.contacts.map((c) => [c.id, c.version]));
    const contacts: (FieldContactNote & { caseKind: FieldCaseKind; caseId: string })[] = [];
    const liveContacts = new Set<string>();
    for (const c of live)
      for (const note of c.contacts) {
        liveContacts.add(note.id);
        if (heldContacts.get(note.id) !== note.version)
          contacts.push({ ...note, caseKind: c.kind, caseId: c.id });
      }
    const forms = await this.uow.run(actor, (tx) => this.forms(tx, live));
    const heldForms = new Map((held.forms ?? []).map((f) => [f.key, f.version]));
    const heldTables = new Map(held.referenceData.map((t) => [t.key, t.version]));
    const tables = await this.uow.run(actor, (tx) => this.referenceData(tx, forms));
    await this.audited(actor, cases);
    return {
      cases,
      removedCases,
      contacts,
      removedContacts: held.contacts.filter((c) => !liveContacts.has(c.id)).map((c) => c.id),
      referenceData: tables.filter((t) => heldTables.get(t.key) !== t.version),
      forms: forms.filter((f) => heldForms.get(f.key) !== f.version),
      approvals: await this.approvalRows(actor, principal),
      notifications: await this.notifications(actor),
    };
  }

  /** Reference-data versions for bootstrap (API contract §5). */
  async referenceVersions(tx: Tx) {
    return (await this.referenceData(tx)).map((t) => ({ key: t.key, version: t.version }));
  }

  /**
   * POST /mobile/briefcase/cases/:kind/:id (MOB-BRF-02): a case the worker may read goes offline.
   * Only an open case; never a restricted or sealed one.
   */
  async add(
    actor: ActorContext,
    principal: Principal,
    kind: FieldCaseKind,
    id: string,
  ): Promise<BriefcaseCase> {
    const caps = capabilitiesOf(principal.permissions);
    const refusal = await this.sources[kind].offlineRefusal(actor, id, caps, true);
    if (refusal === 'deleted' || refusal === 'reassigned') throw new NotFoundError('Case not found.');
    if (refusal === 'closed') throw new ValidationError('Only open cases can be taken offline.', []);
    if (refusal) throw new ForbiddenError('Restricted and sealed cases cannot be taken offline.');
    await this.mark(actor, kind, id, 'added');
    const { settings } = await this.uow.run(actor, (tx) => this.config.settings(tx));
    const [built] = await this.build(actor, caps, [{ kind, id, added: true }], settings, this.clock.now());
    if (!built) throw new NotFoundError('Case not found.');
    await this.audited(actor, [built]);
    return built;
  }

  /** DELETE /mobile/briefcase/cases/:kind/:id: the device removes it after its unsynced work is sent. */
  async remove(actor: ActorContext, kind: FieldCaseKind, id: string): Promise<void> {
    await this.mark(actor, kind, id, 'removed');
  }

  /** Why the user may not write to a case from the device (access lost while offline), or null. */
  async refusal(actor: ActorContext, caps: readonly string[], kind: FieldCaseKind, id: string) {
    const entry = (await this.entries(actor)).get(`${kind}:${id}`);
    return this.sources[kind].offlineRefusal(actor, id, caps, entry === 'added');
  }

  private async eligible(
    actor: ActorContext,
    caps: readonly string[],
    entries?: Map<string, 'added' | 'removed'>,
  ): Promise<CaseRef[]> {
    const marks = entries ?? (await this.entries(actor));
    const out: CaseRef[] = [];
    for (const kind of ['cps', 'service'] as const) {
      const assigned = new Set(await this.sources[kind].assignedCaseIds(actor));
      for (const id of assigned)
        if (marks.get(`${kind}:${id}`) !== 'removed') out.push({ kind, id, added: false });
      for (const [key, action] of marks) {
        const [k, id] = key.split(':') as [FieldCaseKind, string];
        if (k !== kind || action !== 'added' || assigned.has(id)) continue;
        if ((await this.sources[kind].offlineRefusal(actor, id, caps, true)) === null)
          out.push({ kind, id, added: true });
      }
    }
    return out;
  }

  private async build(
    actor: ActorContext,
    caps: readonly string[],
    refs: readonly CaseRef[],
    settings: MobileSettings,
    now: Date,
  ): Promise<BriefcaseCase[]> {
    const historyFrom = new Date(now.getTime() - settings.historyDays * 86_400_000);
    const expiresAt = new Date(now.getTime() + settings.offlineWindowHours * 3_600_000).toISOString();
    const out: BriefcaseCase[] = [];
    for (const ref of refs) {
      try {
        const read = await this.sources[ref.kind].fieldCase(actor, ref.id, caps, historyFrom);
        // A service case's envelopes come from module esign, which builds on module casework.
        const c =
          ref.kind === 'service'
            ? { ...read, envelopes: await this.signatures.envelopes(actor, ref.id, caps) }
            : read;
        out.push({ ...c, version: contentVersion(c), expiresAt });
      } catch (e) {
        // Access changed between the eligibility check and the read: the case is simply not sent.
        if (e instanceof ForbiddenError || e instanceof NotFoundError) continue;
        throw e;
      }
    }
    return out;
  }

  private entries(actor: ActorContext): Promise<Map<string, 'added' | 'removed'>> {
    return this.uow.run(actor, async (tx) => {
      const rows = await tx.db
        .select({ kind: briefcaseCase.caseKind, id: briefcaseCase.caseId, action: briefcaseCase.action })
        .from(briefcaseCase)
        .where(eq(briefcaseCase.userId, actor.userId));
      return new Map(rows.map((r) => [`${r.kind}:${r.id}`, r.action as 'added' | 'removed']));
    });
  }

  private mark(actor: ActorContext, kind: FieldCaseKind, id: string, action: 'added' | 'removed') {
    return this.uow.run(actor, async (tx) => {
      await tx.db
        .insert(briefcaseCase)
        .values({
          agencyId: actor.agencyId,
          userId: actor.userId,
          caseKind: kind,
          caseId: id,
          action,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .onConflictDoUpdate({
          target: [
            briefcaseCase.agencyId,
            briefcaseCase.userId,
            briefcaseCase.caseKind,
            briefcaseCase.caseId,
          ],
          set: {
            action,
            updatedBy: actor.userId,
            updatedAt: tx.now,
            version: sql`${briefcaseCase.version} + 1`,
          },
        });
      await tx.audit({
        action: action === 'added' ? 'mobile.briefcase-case-added' : 'mobile.briefcase-case-removed',
        entityType: RECORD_TYPE[kind],
        entityId: id,
      });
    });
  }

  /**
   * Each case sent to the device is audited as downloaded (who, which device, when), and each person
   * whose health alerts it carries as a sensitive read, as the person profile audits one (MOB-SUM-04).
   */
  private async audited(actor: ActorContext, cases: readonly BriefcaseCase[]) {
    if (!cases.length) return;
    await this.uow.run(actor, async (tx) => {
      for (const c of cases) {
        await tx.audit({ action: 'mobile.case-downloaded', entityType: RECORD_TYPE[c.kind], entityId: c.id });
        for (const p of c.people)
          if (p.alerts?.some((a) => a.kind === HEALTH_ALERT_KIND))
            await tx.audit({
              action: 'person.sensitive-viewed',
              entityType: 'person',
              entityId: p.personId,
              after: { sections: ['health'], purpose: 'mobile-briefcase', caseId: c.id },
            });
      }
    });
  }

  /**
   * The form definitions the cases' assessments need offline (MOB-BRF-04, MOB-FORM-01): each form
   * the case catalogues list and each form an assessment was given on, at its effective version.
   */
  private async forms(tx: Tx, cases: readonly BriefcaseCase[]): Promise<FieldForm[]> {
    const keys = new Set<string>();
    for (const c of cases) {
      for (const t of c.assessmentTemplates ?? []) keys.add(t.form);
      for (const a of c.assessments ?? []) keys.add(a.formKey);
    }
    const out: FieldForm[] = [];
    for (const key of [...keys].sort()) {
      try {
        const { definition, version } = await this.defs.form(tx, key);
        out.push({ key, version, definition });
      } catch (e) {
        // A form with no effective version (a retired legacy one) cannot be filled in anywhere.
        if (!(e instanceof NotFoundError)) throw e;
      }
    }
    return out;
  }

  /** The fixed tables and the code tables the given forms use (codeTables, engine-forms). */
  private async referenceData(tx: Tx, forms: readonly FieldForm[] = []): Promise<ReferenceTable[]> {
    const keys = new Set<string>([...REFERENCE_KEYS, ...forms.flatMap((f) => codeTables(f.definition))]);
    const out: ReferenceTable[] = [];
    for (const key of keys) {
      const values = (await this.codes.values(tx, key).catch(() => [])).map((v) => ({
        key: v.key,
        label: v.label,
      }));
      if (values.length) out.push({ key, version: contentVersion(values), values });
    }
    return out;
  }

  /** The approval inbox, for users who decide approvals (GET /work/approvals). */
  private async approvalRows(actor: ActorContext, principal: Principal) {
    if (!principal.permissions?.has(APPROVAL_DECIDE)) return [];
    const rows = await this.approvals.pending(actor, [...(principal.permissions.keys() ?? [])]);
    return rows.map((r) => ({
      id: r.id,
      version: r.version,
      kind: r.kind,
      title: r.title,
      summary: r.summary,
      submittedAt: r.submittedAt,
      dueAt: r.dueAt,
      ownSubmission: r.ownSubmission,
      link: r.link,
      submittedByName: r.submittedByName,
      within: r.within,
      subjectType: r.subjectType,
      subjectId: r.subjectId,
    }));
  }

  /** The newest notifications of the user's inbox (GET /notifications). */
  private async notifications(actor: ActorContext) {
    const page = await this.inbox.list(actor, { state: 'all', page: 1, pageSize: 100 });
    return page.items;
  }
}
