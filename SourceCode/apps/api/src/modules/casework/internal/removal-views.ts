import { livingArrangement } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import {
  PROVIDER_DIRECTORY,
  type ProviderDirectory,
  type ProviderView,
} from '../../provider/provider.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { PLACEMENT_WORKFLOW, REMOVAL_WORKFLOW } from '../casework.api.js';
import { type ArrangementDetails, overstayDays, stayDays } from './living-arrangement-form.js';
import { exitPart } from './placement-form.js';
import { CaseSafety } from './case-safety.js';
import { RemovalCourtFacts } from './removal-court.js';
import { RemovalRules } from './removal-rules.js';
import { ACTIVE_EPISODE, type LivingArrangementRow, placements, removals } from './removal.store.js';

type States = readonly { key: string; label: string }[];
const label = (states: States, key: string) => states.find((s) => s.key === key)?.label ?? key;

const RATE_CATEGORY_TABLE = 'casework.placement-rate-category';
/** Increment 226 (OOH-D-25): a placement's read-only rate category; period day | month. */
export interface RateCategory {
  readonly category: string;
  readonly label: string;
  readonly period: string;
}

/** Increment 226 (OOH-D-33, 43): an address in parts as one line for the grid ("" parts left out). */
export function addressLine(
  a: { line1?: string; line2?: string; city?: string; state?: string; zip?: string } | undefined,
): string | null {
  if (!a) return null;
  const place = [a.city, [a.state, a.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const line = [a.line1, a.line2, place].filter((p) => p && p.trim()).join(', ');
  return line || null;
}

/**
 * Increment 226 (OOH-D-43): what the per-child grid shows in its Name, Address and phone columns
 * for a living arrangement: the hospital for a hospitalization, else the first caregiver and the
 * home address.
 */
export function arrangementContact(d: ArrangementDetails): {
  name: string | null;
  address: string | null;
  phone: string | null;
} {
  const h = d.hospitalization;
  if (h)
    return {
      name: h.hospitalName || null,
      address: addressLine(h.hospitalAddress) ?? (h.address?.trim() || null),
      phone: h.phone || null,
    };
  return {
    name: d.caregiver1?.trim() || null,
    address: addressLine(d.address),
    phone: d.address?.homePhone?.trim() || d.address?.workPhone?.trim() || null,
  };
}

/**
 * The removal, placement and living arrangement read model of a service case (increments 8, 176):
 * each removal with its CJAMS form, checklist, placements (with the pending exit, change or void)
 * and living arrangements; and every living arrangement of the case, with or without a removal.
 */
@Injectable()
export class RemovalViews {
  constructor(
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    private readonly rules: RemovalRules,
    private readonly removalCourt: RemovalCourtFacts,
    private readonly safety: CaseSafety,
  ) {}

  /** Increment 226 (OOH-D-25): the rate category of a placement structure, or null for none. */
  async rateCategory(tx: Tx, structure: string): Promise<RateCategory | null> {
    const out = (await this.defs.decide(tx, RATE_CATEGORY_TABLE, { structure })).outputs[0] ?? {};
    const category = String(out['category'] ?? '');
    if (!category) return null;
    return { category, label: String(out['label'] ?? ''), period: String(out['period'] ?? '') };
  }

  /**
   * Increment 242 (B4, OOH-20): the reasonable-efforts answers that ask "Reason for not making
   * reasonable efforts*" (`casework.reasonable-efforts-reason`), so the form shows the question when
   * one is chosen. A tenant without the table (a release before 242) gets none.
   */
  async effortsAskingReason(tx: Tx): Promise<string[]> {
    const out: string[] = [];
    for (const effort of await this.codes.keys(tx, 'reasonable-efforts')) {
      const row = (
        await this.defs.decide(tx, 'casework.reasonable-efforts-reason', { effort }).catch(() => null)
      )?.outputs[0];
      if (row?.['reasonRequired'] === true) out.push(effort);
    }
    return out;
  }

  /**
   * Increment 226 (OOH-D-25): the rate category of every current placement structure, so the Add
   * Provider form fills it in, read-only, as soon as a structure is chosen.
   */
  async rateCategories(tx: Tx): Promise<Record<string, RateCategory>> {
    const out: Record<string, RateCategory> = {};
    for (const structure of await this.codes.keys(tx, 'placement-structure')) {
      const rate = await this.rateCategory(tx, structure);
      if (rate) out[structure] = rate;
    }
    return out;
  }

  /**
   * Increment 226 (OOH-D-9, OOH-D-21): one card per child of the case for the removal and placement
   * tabs: the latest safety recommendation (this case's completed safety assessment, else the CPS
   * case's unsafe decision), the current removal (submitted, in care or exit requested) and its open
   * placement. `removalDate` is null when the child is not removed.
   */
  async childrenOf(
    tx: Tx,
    caseId: string,
    people: readonly { personId: string; roles: readonly string[] }[],
    summaries: readonly { id: string }[],
  ) {
    const children = people.filter((p) => p.roles.includes('child')).map((p) => p.personId);
    if (children.length === 0) return [];
    const safety = await this.safety.byChild(tx, caseId);
    const episodes = (await removals(tx, caseId)).filter((e) =>
      (ACTIVE_EPISODE as readonly string[]).includes(e.status),
    );
    const { definition } = await this.defs.currentWorkflow(tx, REMOVAL_WORKFLOW);
    const { definition: placementDefinition } = await this.defs.currentWorkflow(tx, PLACEMENT_WORKFLOW);
    const open = (
      await placements(
        tx,
        episodes.map((e) => e.id),
      )
    ).filter((p) => p.endAt === null);
    const out = [];
    for (const personId of children) {
      // The latest active removal of the child (one at a time; increment 8).
      const e = episodes.filter((x) => x.childPersonId === personId).at(-1) ?? null;
      const p = e ? (open.filter((x) => x.episodeId === e.id).at(-1) ?? null) : null;
      const provider = p ? await this.providers.get(tx, p.providerRefId) : null;
      out.push({
        personId,
        child: summaries.find((s) => s.id === personId) ?? null,
        safetyRecommendation: safety.get(personId) ?? null,
        removalDate: e ? e.removedAt.toISOString() : null,
        removal: e ? { id: e.id, status: e.status, statusLabel: label(definition.states, e.status) } : null,
        inCare: e ? e.status === 'in-care' || e.status === 'exit-requested' : false,
        placement: p
          ? {
              id: p.id,
              status: p.status,
              statusLabel: p.pendingAction ? 'Review' : label(placementDefinition.states, p.status),
              providerName: provider?.name ?? null,
              startAt: p.startAt.toISOString(),
            }
          : null,
      });
    }
    return out;
  }

  async arrangementsOf(tx: Tx, caseId: string) {
    const rows = await tx.db
      .select()
      .from(livingArrangement)
      .where(eq(livingArrangement.caseId, caseId))
      .orderBy(asc(livingArrangement.startAt));
    const { definition } = await this.defs.currentWorkflow(tx, 'casework.living-arrangement');
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: await this.calendar.timeZone(tx) }).format(
      tx.now,
    );
    return rows.reverse().map((a) => this.arrangement(a, definition.states, today));
  }

  private arrangement(a: LivingArrangementRow, states: States, today: string) {
    const details = a.details as ArrangementDetails;
    return {
      id: a.id,
      version: a.version, // Increment 132: sent back as If-Match.
      removalId: a.episodeId,
      childPersonId: a.childPersonId,
      type: a.type,
      startAt: a.startAt.toISOString(),
      endAt: a.endAt?.toISOString() ?? null,
      note: a.note,
      reportedAt: a.reportedAt?.toISOString() ?? null,
      reportReference: a.reportReference,
      status: a.status,
      statusLabel: label(states, a.status),
      decisionNote: a.decisionNote,
      primaryCaregiverPersonId: a.primaryCaregiverPersonId,
      secondaryCaregiverPersonId: a.secondaryCaregiverPersonId,
      details,
      // Increment 226 (OOH-D-43): the per-child grid's Name, Address and phone.
      ...arrangementContact(details),
      overstayDays: overstayDays(
        details.hospitalization,
        a.endAt ? a.endAt.toISOString().slice(0, 10) : today,
      ),
      // Increment 184 (OOH-51): the CJAMS Total length of stay.
      lengthOfStayDays: stayDays(
        details.hospitalization,
        a.startAt.toISOString().slice(0, 10),
        a.endAt ? a.endAt.toISOString().slice(0, 10) : today,
      ),
    };
  }

  async removalsOf(
    tx: Tx,
    caseId: string,
    summaries: readonly { id: string }[],
    names: Record<string, string>,
  ) {
    const episodes = await removals(tx, caseId);
    if (episodes.length === 0) return [];
    const { definition } = await this.defs.currentWorkflow(tx, REMOVAL_WORKFLOW);
    const { definition: placementDefinition } = await this.defs.currentWorkflow(tx, PLACEMENT_WORKFLOW);
    const all = await placements(
      tx,
      episodes.map((e) => e.id),
    );
    const providers = new Map<string, ProviderView>();
    for (const p of all)
      if (!providers.has(p.providerRefId))
        providers.set(p.providerRefId, await this.providers.get(tx, p.providerRefId));
    const away = await this.arrangementsOf(tx, caseId);
    const known = new Map<string, RateCategory | null>();
    const structureOf = (p: (typeof all)[number]) =>
      (p.details as { structure?: string } | null)?.structure ?? '';
    for (const structure of new Set(all.map(structureOf)))
      if (structure) known.set(structure, await this.rateCategory(tx, structure));
    const rates = (p: (typeof all)[number]) => known.get(structureOf(p)) ?? null;
    const out = [];
    for (const e of episodes.reverse()) {
      const cjams = e.cjams as Record<string, unknown>;
      out.push({
        id: e.id,
        version: e.version,
        episodeNo: e.episodeNo,
        status: e.status,
        statusLabel: label(definition.states, e.status),
        child: summaries.find((s) => s.id === e.childPersonId) ?? null,
        childPersonId: e.childPersonId,
        removedAt: e.removedAt.toISOString(),
        manner: e.manner,
        reasons: e.reasons,
        caretakerStructure: e.caretakerStructure,
        legalCustody: e.legalCustody,
        circumstances: e.circumstances,
        // Increment 176: the CJAMS removal form.
        circumstanceAnswers: e.circumstanceAnswers,
        removedFrom: {
          ...((cjams['removedFrom'] as object | undefined) ?? {}),
          primaryCaregiverPersonId: e.removedFromPrimaryPersonId,
          secondaryCaregiverPersonId: e.removedFromSecondaryPersonId,
        },
        placedOnEntry: cjams['placedOnEntry'] ?? null,
        efforts: cjams['efforts'] ?? {},
        justification: cjams['justification'] ?? null,
        disability: cjams['disability'] ?? null,
        shelterAuthorization: cjams['shelterAuthorization'] ?? null,
        shelterHearing: e.shelterHearingOn
          ? {
              on: e.shelterHearingOn,
              contraryToWelfare: e.contraryToWelfare,
              removalNecessary: e.removalNecessary,
              reasonableEfforts: e.reasonableEfforts,
            }
          : null,
        ...(await this.removalCourt.facts(tx, e)),
        decisionNote: e.decisionNote,
        decidedBy: e.decidedBy ? (names[e.decidedBy] ?? '') : null,
        exit: e.exitAt
          ? {
              at: e.exitAt.toISOString(),
              reason: e.exitReason,
              note: e.exitNote,
              transferAgency: e.exitTransferAgency,
            }
          : null,
        // AFCARS removal facts (increment 34).
        environmentAtRemoval: e.environmentAtRemoval,
        trafficking: {
          before: e.traffickingBefore,
          beforeReportedOn: e.traffickingBeforeReportedOn,
          inCare: e.traffickingInCare,
          inCareReportDates: e.traffickingInCareReportDates,
        },
        noUnsafeReason: e.noUnsafeReason,
        checks: await this.rules.checks(tx, e),
        livingArrangements: away.filter((a) => a.removalId === e.id),
        placements: all
          .filter((p) => p.episodeId === e.id)
          .reverse()
          .map((p) => ({
            id: p.id,
            version: p.version,
            status: p.status,
            statusLabel: p.pendingAction ? 'Review' : label(placementDefinition.states, p.status),
            pendingAction: p.pendingAction,
            provider: providers.get(p.providerRefId) ?? null,
            // Increment 226 (OOH-D-23, 25, 33): the grid's Name and Address, and the rate category.
            name: providers.get(p.providerRefId)?.name ?? null,
            address: providers.get(p.providerRefId)?.address ?? null,
            rateCategory: rates(p),
            setting: p.setting,
            location: p.location,
            jurisdiction: p.jurisdiction,
            startAt: p.startAt.toISOString(),
            endAt: p.endAt?.toISOString() ?? null,
            endReason: p.endReason,
            justification: p.justification,
            decisionNote: p.decisionNote,
            details: p.details,
            exit: p.exitType
              ? {
                  at: p.exitAt?.toISOString() ?? null,
                  type: p.exitType,
                  reason: p.exitReason,
                  comments: p.exitComments,
                  // Increment 266: the exit's luggage answer and least restrictive explanation.
                  luggage: exitPart(p.details).luggage ?? null,
                  justification: exitPart(p.details).justification ?? null,
                }
              : null,
            voidReason: p.voidReason,
          })),
      });
    }
    return out;
  }
}
