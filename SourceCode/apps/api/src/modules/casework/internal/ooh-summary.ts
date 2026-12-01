import { NotFoundError } from '@ccwis/contracts';
import { Inject, Injectable } from '@nestjs/common';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { PERSON_DIRECTORY, type PersonDirectory, type PersonSummary } from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import {
  dayIn,
  factMatches,
  type OohFact,
  type OohFactScope,
  type OohTimelineKind,
} from './ooh-fact-port.js';
import { OohFactSources } from './ooh-fact-sources.js';
import {
  daysBetween,
  evaluateChecklist,
  nearestDue,
  OOH_PHASE_KEYS,
  OOH_REQUIREMENTS_TABLE,
  type OohFactAvailability,
  type OohPhaseKey,
  type OohRequirementItem,
  type OohRequirementRow,
  parseRows,
  tally,
} from './ooh-requirements.js';
import { activeRemovals } from './removal.store.js';

/** How many nearest due items the KPI strip and the next steps take. */
const NEXT_DUE_LIMIT = 5;
const NEXT_STEPS_FROM_CHECKLISTS = 3;
/** The removal statuses in which the child is in care (approved). */
const IN_CARE = ['in-care', 'exit-requested'];

export interface OohChecklists {
  readonly entry: readonly OohRequirementItem[];
  readonly first60: readonly OohRequirementItem[];
  readonly ongoing: readonly OohRequirementItem[];
  /** B6: the placement next steps, counted from the current placement; empty without one. */
  readonly nextSteps: readonly OohRequirementItem[];
}

export interface OohChildRequirements {
  readonly childPersonId: string;
  readonly child: PersonSummary | null;
  readonly removalId: string;
  /** The removal date, YYYY-MM-DD. */
  readonly removalOn: string;
  /** The removal is approved (in care); a submitted removal is not yet. */
  readonly inCare: boolean;
  readonly placementOn: string | null;
  readonly checklists: OohChecklists;
  readonly tallies: Record<keyof OohChecklists, ReturnType<typeof tally>>;
}

export interface OohRequirementsView {
  readonly caseId: string;
  readonly today: string;
  readonly table: { readonly key: string; readonly version: number };
  /** The registered fact sources and whether this viewer may read each. */
  readonly sources: readonly { readonly key: string; readonly visible: boolean }[];
  readonly children: readonly OohChildRequirements[];
}

export interface OohCurrentPlacement {
  readonly kind: 'placement' | 'living-arrangement';
  /** The provider's name, or the living arrangement type. */
  readonly name: string;
  /** The placement setting label. */
  readonly detail: string | null;
  readonly startOn: string | null;
  readonly recordId: string | null;
}

export interface OohLegalStatus {
  /** The custodian type label, e.g. "Agency". */
  readonly label: string;
  readonly detail: string | null;
  readonly fromOn: string | null;
  readonly recordId: string | null;
}

export interface OohDueItem extends OohRequirementItem {
  readonly childPersonId: string;
}

export interface OohChildKpis {
  readonly childPersonId: string;
  /** Days since the removal date; null while the removal waits for approval. */
  readonly daysInCare: number | null;
  readonly currentPlacement: OohCurrentPlacement | null;
  /** The open legal custody; null when none is recorded or the viewer may not read court records. */
  readonly legalStatus: OohLegalStatus | null;
}

export interface OohNextHearing {
  readonly on: string;
  readonly label: string;
  readonly childPersonId: string | null;
  readonly recordId: string | null;
}

export interface OohTimelineEntry {
  readonly kind: OohTimelineKind;
  readonly childPersonId: string | null;
  readonly on: string | null;
  readonly until: string | null;
  readonly label: string;
  readonly detail: string | null;
  readonly status: string | null;
  readonly recordId: string | null;
}

export interface OohNextStep {
  readonly childPersonId: string;
  /** placement: a B6 next step of the current placement; checklist: one of the nearest due items. */
  readonly source: 'placement' | 'checklist';
  readonly phase: OohPhaseKey;
  readonly item: string;
  readonly label: string;
  readonly link: string;
  readonly status: OohRequirementItem['status'];
  readonly dueOn: string | null;
}

export interface OohSummaryView extends OohRequirementsView {
  readonly kpis: {
    readonly children: readonly OohChildKpis[];
    /** The earliest scheduled hearing today or later; null when none (or court records are not readable). */
    readonly nextHearing: OohNextHearing | null;
    readonly nextDue: readonly OohDueItem[];
    /** Whether the viewer may read court records (legal status and hearings come from them). */
    readonly courtVisible: boolean;
  };
  /** Removals, placements, living arrangements, legal custody and court events, newest first. */
  readonly timeline: readonly OohTimelineEntry[];
  readonly nextSteps: readonly OohNextStep[];
}

const CHECKLIST_OF: Record<OohPhaseKey, keyof OohChecklists> = {
  entry: 'entry',
  'first-60': 'first60',
  ongoing: 'ongoing',
  'next-step': 'nextSteps',
};

/** The latest fact of these keys about the child still open today (no end, or ending today or later). */
function openFact(facts: readonly OohFact[], keys: readonly string[], childPersonId: string, today: string) {
  return (
    facts
      .filter(
        (f) =>
          keys.some((k) => factMatches(k, f.fact)) &&
          f.childPersonId === childPersonId &&
          f.on !== null &&
          f.on <= today &&
          (!f.until || f.until >= today),
      )
      .sort((a, b) => (a.on! < b.on! ? 1 : -1))[0] ?? null
  );
}

/**
 * Increment 233 (OOH-2, 3, 4; UI section; B6, B12, B15): the out-of-home checklists of a service
 * case's children in care, the KPIs (days in care, current placement, legal status, next hearing,
 * next due items), the placement, legal custody and court timeline, and the next steps. Computed
 * on read from the registered fact sources; the web rail is increment 244.
 */
@Injectable()
export class OohSummary {
  constructor(
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    private readonly sources: OohFactSources,
  ) {}

  /** The checklists of the case's children in care (or of one child). */
  async requirements(
    tx: Tx,
    caseId: string,
    permissions: ReadonlySet<string>,
    childId?: string,
  ): Promise<OohRequirementsView> {
    return (await this.compute(tx, caseId, permissions, childId)).view;
  }

  async summary(tx: Tx, caseId: string, permissions: ReadonlySet<string>): Promise<OohSummaryView> {
    const { view, facts, visible } = await this.compute(tx, caseId, permissions);
    const today = view.today;
    const courtVisible = visible.has('court');
    const children = view.children.map((c): OohChildKpis => {
      const placed = openFact(facts, ['removal.placement'], c.childPersonId, today);
      const staying = placed ? null : openFact(facts, ['removal.living-arrangement'], c.childPersonId, today);
      const where = placed ?? staying;
      const custody = openFact(facts, ['court.custody'], c.childPersonId, today);
      return {
        childPersonId: c.childPersonId,
        daysInCare: c.inCare ? Math.max(0, daysBetween(c.removalOn, today)) : null,
        currentPlacement: where
          ? {
              kind: placed ? 'placement' : 'living-arrangement',
              name: where.label,
              detail: where.detail ?? null,
              startOn: where.on,
              recordId: where.recordId ?? null,
            }
          : null,
        legalStatus: custody
          ? {
              label: custody.label,
              detail: custody.detail ?? null,
              fromOn: custody.on,
              recordId: custody.recordId ?? null,
            }
          : null,
      };
    });
    const hearing =
      facts
        .filter((f) => factMatches('court.hearing-scheduled', f.fact) && f.on !== null && f.on >= today)
        .sort((a, b) => (a.on! < b.on! ? -1 : 1))[0] ?? null;
    const due = view.children.flatMap((c) =>
      [...c.checklists.entry, ...c.checklists.first60, ...c.checklists.ongoing].map((i) => ({
        ...i,
        childPersonId: c.childPersonId,
      })),
    );
    const timeline = facts
      .filter((f) => f.timeline)
      .map((f): OohTimelineEntry => ({
        kind: f.timeline!,
        childPersonId: f.childPersonId,
        on: f.on,
        until: f.until ?? null,
        label: f.label,
        detail: f.detail ?? null,
        status: f.status ?? null,
        recordId: f.recordId ?? null,
      }))
      .sort((a, b) => ((a.on ?? '') < (b.on ?? '') ? 1 : (a.on ?? '') > (b.on ?? '') ? -1 : 0));
    const step = (
      childPersonId: string,
      source: OohNextStep['source'],
      i: OohRequirementItem,
    ): OohNextStep => ({
      childPersonId,
      source,
      phase: i.phase,
      item: i.item,
      label: i.label,
      link: i.link,
      status: i.status,
      dueOn: i.dueOn,
    });
    const nextSteps = [
      ...view.children.flatMap((c) =>
        c.checklists.nextSteps
          .filter((i) => i.status === 'due' || i.status === 'overdue')
          .map((i) => step(c.childPersonId, 'placement', i)),
      ),
      ...nearestDue(due, NEXT_STEPS_FROM_CHECKLISTS).map((i) => step(i.childPersonId, 'checklist', i)),
    ];
    return {
      ...view,
      kpis: {
        children,
        nextHearing: hearing
          ? {
              on: hearing.on!,
              label: hearing.label,
              childPersonId: hearing.childPersonId,
              recordId: hearing.recordId ?? null,
            }
          : null,
        nextDue: nearestDue(due, NEXT_DUE_LIMIT),
        courtVisible,
      },
      timeline,
      nextSteps,
    };
  }

  private async compute(tx: Tx, caseId: string, permissions: ReadonlySet<string>, childId?: string) {
    const today = await this.calendar.today(tx);
    const timeZone = await this.calendar.timeZone(tx);
    // The child's current removal: the latest that is submitted, in care or exit requested.
    const latest = new Map<string, Awaited<ReturnType<typeof activeRemovals>>[number]>();
    for (const r of await activeRemovals(tx, caseId)) {
      const seen = latest.get(r.childPersonId);
      if (!seen || seen.removedAt < r.removedAt) latest.set(r.childPersonId, r);
    }
    if (childId && !latest.has(childId))
      throw new NotFoundError('This child has no current removal on the case.');
    const childIds = childId ? [childId] : [...latest.keys()];
    const scope: OohFactScope = { caseId, childPersonIds: childIds, timeZone, today };

    const all = this.sources.all();
    const visible = new Set(
      all.filter((s) => !s.readPermission || permissions.has(s.readPermission)).map((s) => s.key),
    );
    const facts: OohFact[] = [];
    for (const s of all) if (visible.has(s.key)) facts.push(...(await s.collect(tx, scope)));
    const available: OohFactAvailability = {
      tracked: (fact) => all.some((s) => s.provides(fact)),
      visible: (fact) => all.some((s) => visible.has(s.key) && s.provides(fact)),
    };

    let version = 0;
    const rows = new Map<OohPhaseKey, OohRequirementRow[]>();
    for (const phase of OOH_PHASE_KEYS) {
      const decided = await this.defs.decide(tx, OOH_REQUIREMENTS_TABLE, { phase });
      version = decided.tableVersion;
      rows.set(phase, parseRows(phase, decided.outputs));
    }

    const people = new Map((await this.persons.summaries(tx, childIds)).map((p) => [p.id, p]));
    const children = childIds.map((childPersonId): OohChildRequirements => {
      const removal = latest.get(childPersonId)!;
      const removalOn = dayIn(removal.removedAt, timeZone);
      const where =
        openFact(facts, ['removal.placement'], childPersonId, today) ??
        openFact(facts, ['removal.living-arrangement'], childPersonId, today);
      const dates = {
        childPersonId,
        birthDate: people.get(childPersonId)?.birthDate ?? null,
        removalOn,
        placementOn: where?.on ?? null,
        today,
      };
      const lists = Object.fromEntries(
        OOH_PHASE_KEYS.map((phase) => [
          CHECKLIST_OF[phase],
          // The placement next steps exist only once the child has a placement.
          phase === 'next-step' && !dates.placementOn
            ? []
            : evaluateChecklist(rows.get(phase) ?? [], facts, dates, available),
        ]),
      ) as unknown as OohChecklists;
      return {
        childPersonId,
        child: people.get(childPersonId) ?? null,
        removalId: removal.id,
        removalOn,
        inCare: IN_CARE.includes(removal.status),
        placementOn: dates.placementOn,
        checklists: lists,
        tallies: {
          entry: tally(lists.entry),
          first60: tally(lists.first60),
          ongoing: tally(lists.ongoing),
          nextSteps: tally(lists.nextSteps),
        },
      };
    });

    const view: OohRequirementsView = {
      caseId,
      today,
      table: { key: OOH_REQUIREMENTS_TABLE, version },
      sources: all.map((s) => ({ key: s.key, visible: visible.has(s.key) })),
      children,
    };
    return { view, facts, visible };
  }
}
