import {
  caseAssessment,
  caseContact,
  livingArrangement,
  permanencyPlan,
  removalEpisode,
  serviceLog,
  servicePlan,
  visitationPlan,
} from '@ccwis/db';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import {
  DOCUMENT_DIRECTORY,
  DOCUMENT_SUBJECTS,
  type DocumentDirectory,
} from '../../documents/documents.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { PERSON_DIRECTORY, PERSON_SENSITIVE_READ, type PersonDirectory } from '../../person/person.api.js';
import { PROVIDER_DIRECTORY, type ProviderDirectory } from '../../provider/provider.api.js';
import {
  ASSESSMENT_FINISHED,
  DEFINITION_READER,
  type DefinitionReader,
} from '../../workflow/workflow.api.js';
import { members } from './casework.store.js';
import { serviceLogFactDay, socialHistoryChild } from './ooh-fact-days.js';
import {
  dayIn,
  OOH_FACT_SOURCES,
  type OohFact,
  type OohFactRegistry,
  type OohFactScope,
  type OohFactSource,
  providesAny,
} from './ooh-fact-port.js';
import { placements } from './removal.store.js';

/**
 * Increment 233: the registry of out-of-home fact sources (`OOH_FACT_SOURCES`). Sources register
 * when their module starts; the summary asks every registered source.
 */
@Injectable()
export class OohFactSources implements OohFactRegistry {
  private readonly sources: OohFactSource[] = [];

  register(source: OohFactSource): void {
    if (this.sources.some((s) => s.key === source.key))
      throw new Error(`Out-of-home fact source ${source.key} is registered twice`);
    this.sources.push(source);
  }

  all(): readonly OohFactSource[] {
    return this.sources;
  }
}

/** Joins the registry on start (each source below). */
abstract class Registered implements OnModuleInit, OohFactSource {
  abstract readonly key: string;
  readonly readPermission?: string;
  abstract readonly provides: (fact: string) => boolean;
  abstract collect(tx: Tx, scope: OohFactScope): Promise<readonly OohFact[]>;
  constructor(protected readonly registry: OohFactRegistry) {}
  onModuleInit(): void {
    this.registry.register(this);
  }
}

export { serviceLogFactDay, socialHistoryChild };

const day = (at: Date | null | undefined, scope: OohFactScope) => (at ? dayIn(at, scope.timeZone) : null);

/**
 * Finished (approved, or completed without approval) assessments on the service case:
 * `assessment.<template>`, about each child the assessment covers, or the whole case.
 */
@Injectable()
export class OohAssessmentFacts extends Registered {
  readonly key = 'assessment';
  readonly provides = providesAny(['assessment']);
  constructor(
    @Inject(OOH_FACT_SOURCES) registry: OohFactRegistry,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
  ) {
    super(registry);
  }

  async collect(tx: Tx, scope: OohFactScope): Promise<OohFact[]> {
    const rows = await tx.db
      .select()
      .from(caseAssessment)
      .where(
        and(
          eq(caseAssessment.caseId, scope.caseId),
          inArray(caseAssessment.status, [...ASSESSMENT_FINISHED]),
          isNull(caseAssessment.deletedAt),
        ),
      );
    const labels = new Map<string, string>();
    for (const t of new Set(rows.map((r) => r.template)))
      labels.set(t, (await this.codes.labelOf(tx, 'inhome-assessment-type', t)) ?? t);
    return rows.flatMap((r) => {
      const children = r.childPersonIds.length
        ? r.childPersonIds
        : r.childPersonId
          ? [r.childPersonId]
          : [null];
      const on = day(r.decidedAt ?? r.submittedAt ?? r.updatedAt, scope);
      return children.map((childPersonId) => ({
        fact: `assessment.${r.template}`,
        childPersonId,
        on,
        label: labels.get(r.template) ?? r.template,
        recordId: r.id,
      }));
    });
  }
}

/**
 * The child's removal (approved), placements (approved, ended) and living arrangements (active):
 * `removal.removal`, `removal.placement`, `removal.living-arrangement`, with the timeline.
 */
@Injectable()
export class OohRemovalFacts extends Registered {
  readonly key = 'removal';
  readonly provides = providesAny(['removal.removal', 'removal.placement', 'removal.living-arrangement']);
  constructor(
    @Inject(OOH_FACT_SOURCES) registry: OohFactRegistry,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
  ) {
    super(registry);
  }

  async collect(tx: Tx, scope: OohFactScope): Promise<OohFact[]> {
    if (!scope.childPersonIds.length) return [];
    const episodes = await tx.db
      .select()
      .from(removalEpisode)
      .where(
        and(
          eq(removalEpisode.caseId, scope.caseId),
          inArray(removalEpisode.childPersonId, [...scope.childPersonIds]),
          inArray(removalEpisode.status, ['in-care', 'exit-requested', 'ended']),
        ),
      );
    const out: OohFact[] = [];
    const label = async (table: string, key: string | null) =>
      key ? ((await this.codes.labelOf(tx, table, key)) ?? key) : null;
    for (const e of episodes)
      out.push({
        fact: 'removal.removal',
        childPersonId: e.childPersonId,
        on: day(e.removedAt, scope),
        until: day(e.exitAt, scope),
        label: 'Removed from home',
        detail: await label('removal-manner', e.manner),
        recordId: e.id,
        timeline: 'removal',
      });
    const child = new Map(episodes.map((e) => [e.id, e.childPersonId]));
    for (const p of await placements(
      tx,
      episodes.map((e) => e.id),
    )) {
      if (p.status !== 'approved' && p.status !== 'ended') continue;
      const provider = await this.providers.get(tx, p.providerRefId);
      out.push({
        fact: 'removal.placement',
        childPersonId: child.get(p.episodeId) ?? null,
        on: day(p.startAt, scope),
        until: day(p.endAt ?? p.exitAt, scope),
        label: provider.name,
        detail: await label('placement-setting', p.setting),
        recordId: p.id,
        timeline: 'placement',
      });
    }
    const stays = await tx.db
      .select()
      .from(livingArrangement)
      .where(
        and(
          eq(livingArrangement.caseId, scope.caseId),
          inArray(livingArrangement.childPersonId, [...scope.childPersonIds]),
          eq(livingArrangement.status, 'active'),
        ),
      );
    for (const a of stays)
      out.push({
        fact: 'removal.living-arrangement',
        childPersonId: a.childPersonId,
        on: day(a.startAt, scope),
        until: day(a.endAt, scope),
        label: (await label('living-arrangement-type', a.type)) ?? a.type,
        recordId: a.id,
        timeline: 'living-arrangement',
      });
    return out;
  }
}

/**
 * Plans and records on the service case: approved permanency plans, social history, family
 * meeting notes, approved service plan versions, visitation plans and the service log.
 */
@Injectable()
export class OohPlanFacts extends Registered {
  readonly key = 'casework';
  readonly provides = providesAny([
    'casework.permanency-plan',
    'casework.social-history',
    'casework.meeting',
    'casework.service-plan-approved',
    'casework.visitation-plan',
    'casework.service-log',
  ]);
  constructor(
    @Inject(OOH_FACT_SOURCES) registry: OohFactRegistry,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
  ) {
    super(registry);
  }

  async collect(tx: Tx, scope: OohFactScope): Promise<OohFact[]> {
    const out: OohFact[] = [];
    const { caseId } = scope;
    for (const p of await tx.db.select().from(permanencyPlan).where(eq(permanencyPlan.caseId, caseId)))
      if (['approved', 'superseded', 'ended'].includes(p.status))
        out.push({
          fact: 'casework.permanency-plan',
          childPersonId: p.childPersonId,
          on: p.goalSetOn,
          label: `Permanency plan version ${p.versionNo}`,
          recordId: p.id,
        });
    // Social history (increment 183) and meeting notes (increment 104): case records by form.
    const forms = new Map<string, string>([['casework.social-history', 'casework.social-history']]);
    const meeting = (await this.defs.decide(tx, 'case-records.kinds', { kind: 'meeting' })).outputs[0];
    if (meeting?.['form']) forms.set(String(meeting['form']), 'casework.meeting');
    for (const r of await this.responses.list(tx, 'casework.service-case.record', caseId)) {
      const fact = forms.get(r.formKey);
      if (fact)
        out.push({
          fact,
          // Demo validation of video 15 (OOH-37, B15): the social history is one per child (its
          // `child` answer, increment 247); a record from before that, or a meeting, is case-wide.
          childPersonId: fact === 'casework.social-history' ? socialHistoryChild(r.answers, scope) : null,
          on: day(new Date(r.completedAt), scope),
          label: fact === 'casework.meeting' ? 'Family meeting notes' : 'Social history',
          recordId: r.id,
        });
    }
    for (const p of await tx.db.select().from(servicePlan).where(eq(servicePlan.caseId, caseId)))
      if (p.status === 'approved' && p.decidedAt && !p.deletedAt)
        out.push({
          fact: 'casework.service-plan-approved',
          childPersonId: null,
          on: day(p.decidedAt, scope),
          label: p.name ? `${p.name} (version ${p.versionNo})` : `Service plan version ${p.versionNo}`,
          recordId: p.id,
        });
    const visits = await tx.db
      .select()
      .from(visitationPlan)
      .where(and(eq(visitationPlan.caseId, caseId), isNull(visitationPlan.deletedAt)));
    for (const v of visits)
      out.push({
        fact: 'casework.visitation-plan',
        childPersonId: v.childPersonId,
        on: v.establishedOn,
        label: `Visitation plan with ${v.visitor}`,
        recordId: v.id,
      });
    const logs = await tx.db
      .select()
      .from(serviceLog)
      .where(and(eq(serviceLog.caseId, caseId), isNull(serviceLog.deletedAt)));
    for (const l of logs)
      out.push({
        fact: 'casework.service-log',
        childPersonId: null,
        on: serviceLogFactDay(l),
        label: l.service,
        recordId: l.id,
      });
    return out;
  }
}

/**
 * Completed contacts on the case: the caseworker visit with each child (`casework.contact-visit`
 * decides which types count), and contacts with a parent, a caregiver or a provider.
 */
@Injectable()
export class OohContactFacts extends Registered {
  readonly key = 'contact';
  readonly provides = providesAny([
    'contact.caseworker-visit',
    'contact.parent',
    'contact.caregiver',
    'contact.provider',
  ]);
  constructor(
    @Inject(OOH_FACT_SOURCES) registry: OohFactRegistry,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
  ) {
    super(registry);
  }

  async collect(tx: Tx, scope: OohFactScope): Promise<OohFact[]> {
    const rows = (await tx.db.select().from(caseContact).where(eq(caseContact.caseId, scope.caseId))).filter(
      (r) => r.completed && !r.addendumOf,
    );
    if (!rows.length) return [];
    const roles = new Map((await members(tx, scope.caseId)).map((m) => [m.personId, m.roles]));
    const visitTypes = new Set<string>();
    const labels = new Map<string, string>();
    for (const type of new Set(rows.map((r) => r.type))) {
      const out = (await this.defs.decide(tx, 'casework.contact-visit', { type })).outputs[0];
      if (out?.['countsAsVisit'] === true) visitTypes.add(type);
      labels.set(type, (await this.codes.labelOf(tx, 'contact-type', type)) ?? type);
    }
    const out: OohFact[] = [];
    for (const r of rows) {
      const on = day(r.occurredAt, scope);
      const base = { on, label: `${labels.get(r.type) ?? r.type} contact`, recordId: r.id };
      if (visitTypes.has(r.type))
        for (const childPersonId of scope.childPersonIds)
          if (r.participantPersonIds.includes(childPersonId))
            out.push({ ...base, fact: 'contact.caseworker-visit', childPersonId });
      const has = (role: string) => r.participantPersonIds.some((id) => roles.get(id)?.includes(role));
      if (has('parent')) out.push({ ...base, fact: 'contact.parent', childPersonId: null });
      if (has('caregiver')) out.push({ ...base, fact: 'contact.caregiver', childPersonId: null });
      if (r.purpose === 'service-provider' || r.purposes.includes('service-provider'))
        out.push({ ...base, fact: 'contact.provider', childPersonId: null });
    }
    return out;
  }
}

/** Documents filed on the service case (`documents.case`). The directory gives no dates. */
@Injectable()
export class OohDocumentFacts extends Registered {
  readonly key = 'documents';
  readonly provides = providesAny(['documents.case']);
  constructor(
    @Inject(OOH_FACT_SOURCES) registry: OohFactRegistry,
    @Inject(DOCUMENT_DIRECTORY) private readonly documents: DocumentDirectory,
  ) {
    super(registry);
  }

  async collect(tx: Tx, scope: OohFactScope): Promise<OohFact[]> {
    const ids = await this.documents.idsFor(tx, DOCUMENT_SUBJECTS.serviceCase, scope.caseId);
    if (!ids.length) return [];
    return [
      {
        fact: 'documents.case',
        childPersonId: null,
        on: null,
        label: ids.length === 1 ? '1 document on the case' : `${ids.length} documents on the case`,
      },
    ];
  }
}

/** The child's person record: primary citizenship (no date) and education records. */
@Injectable()
export class OohPersonFacts extends Registered {
  readonly key = 'person';
  readonly provides = providesAny(['person.citizenship', 'person.education']);
  constructor(
    @Inject(OOH_FACT_SOURCES) registry: OohFactRegistry,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
  ) {
    super(registry);
  }

  async collect(tx: Tx, scope: OohFactScope): Promise<OohFact[]> {
    if (!scope.childPersonIds.length) return [];
    const out: OohFact[] = [];
    for (const p of await this.persons.demographics(tx, scope.childPersonIds))
      if (p.citizenship)
        out.push({
          fact: 'person.citizenship',
          childPersonId: p.id,
          on: null,
          label: 'Primary citizenship recorded',
        });
    for (const w of await this.persons.wellbeing(tx, scope.childPersonIds))
      for (const e of w.education)
        out.push({ fact: 'person.education', childPersonId: w.id, on: e.fromOn, label: 'Education record' });
    return out;
  }
}

/**
 * The child's health records (dates only; what they say stays in the person profile). Health is
 * sensitive: a viewer without `person.sensitive.read` sees "no access" on these items.
 */
@Injectable()
export class OohHealthFacts extends Registered {
  readonly key = 'person-health';
  override readonly readPermission = PERSON_SENSITIVE_READ;
  readonly provides = providesAny(['person.health']);
  constructor(
    @Inject(OOH_FACT_SOURCES) registry: OohFactRegistry,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
  ) {
    super(registry);
  }

  async collect(tx: Tx, scope: OohFactScope): Promise<OohFact[]> {
    if (!scope.childPersonIds.length) return [];
    return (await this.persons.wellbeing(tx, scope.childPersonIds)).flatMap((w) =>
      w.health.map((h) => ({
        fact: 'person.health',
        childPersonId: w.id,
        on: h.fromOn,
        label: 'Health record',
      })),
    );
  }
}

/** The casework sources, for the module's providers list. */
export const CASEWORK_OOH_FACT_SOURCES = [
  OohAssessmentFacts,
  OohRemovalFacts,
  OohPlanFacts,
  OohContactFacts,
  OohDocumentFacts,
  OohPersonFacts,
  OohHealthFacts,
];
