import { Inject, Injectable } from '@nestjs/common';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { type RemovalFacts, SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { COURT_READER, type CourtOrderFact, type CourtReader } from '../../court/court.api.js';
import {
  ageOn,
  PERSON_DIRECTORY,
  PERSON_ELIGIBILITY,
  type PersonDirectory,
  type PersonEligibilityFacts,
  type PersonEligibilityReader,
} from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { PROVIDER_DIRECTORY, type ProviderDirectory } from '../../provider/provider.api.js';

export interface PlacementRow {
  /** Increment 183 (FD 11 img37 Placement/Living Type): a placement or a living arrangement. */
  readonly kind?: 'placement' | 'living';
  readonly providerId: string;
  readonly provider: string;
  /** Increment 183: the provider's id in the provider product, and its address (one line). */
  readonly providerNumber?: string | null;
  readonly providerAddress?: string | null;
  /** Increment 183: CJAMS "Is Living Arrangement same as Placement?" (no living arrangement overlaps it). */
  readonly sameAsPlacement?: boolean;
  readonly setting: string;
  readonly status: string;
  readonly startOn: string;
  readonly endOn: string | null;
  /** CJAMS "Is Placement Reimbursable?": a fully licensed provider. */
  readonly reimbursable: boolean;
}

export interface HouseholdPerson {
  readonly personId: string;
  readonly name: string;
  readonly personNumber: string;
  /** relationship-type of this person to the child, when recorded. */
  readonly relationship: string | null;
  readonly isCaregiver: boolean;
  readonly isParent: boolean;
  readonly address: string | null;
}

/** What a IV-E determination inherits from the case, court and person records (FD 11; increment 170). */
export interface Inherited {
  readonly facts: RemovalFacts;
  readonly removedOn: string;
  readonly exitOn: string | null;
  readonly today: string;
  readonly orders: readonly CourtOrderFact[];
  readonly child: {
    readonly id: string;
    readonly name: string;
    readonly personNumber: string;
    readonly birthDate: string | null;
    readonly age: number | null;
    readonly ageAtRemoval: number | null;
    readonly usCitizen: string | null;
    readonly safeHaven: boolean;
  };
  /** The case's household members other than the child ("Name (id) – relationship"). */
  readonly household: readonly HouseholdPerson[];
  /** FD 11: "Child Removed from › Primary caregiver" — the child's recorded caregivers. */
  readonly removedFrom: readonly HouseholdPerson[];
  readonly placements: readonly PlacementRow[];
  readonly personFacts: readonly PersonEligibilityFacts[];
}

/** Gathers the inherited facts through the other modules' public contracts. */
@Injectable()
export class IveInherited {
  constructor(
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(COURT_READER) private readonly court: CourtReader,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(PERSON_ELIGIBILITY) private readonly eligibility: PersonEligibilityReader,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
  ) {}

  async gather(
    tx: Tx,
    row: { caseId: string; removalEpisodeId: string; childPersonId: string },
  ): Promise<Inherited> {
    const facts = await this.cases.removalFacts(tx, row.removalEpisodeId);
    const tz = await this.calendar.timeZone(tx);
    const day = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(d);
    const today = await this.calendar.today(tx);
    const removedOn = day(facts.removedAt);
    const ctx = await this.cases.context(tx, row.caseId);
    const memberIds = [...new Set([row.childPersonId, ...ctx.members.map((m) => m.personId)])];
    const people = await this.persons.summaries(tx, memberIds);
    const links = await this.persons.relationshipsAmong(tx, memberIds);
    const parents = new Set((await this.persons.parentsOf(tx, [row.childPersonId])).map((p) => p.parentId));
    const personFacts = await this.eligibility.eligibilityFacts(tx, memberIds);
    const child = people.find((p) => p.id === row.childPersonId);
    const childFacts = personFacts.find((p) => p.id === row.childPersonId);
    const household: HouseholdPerson[] = people
      .filter((p) => p.id !== row.childPersonId)
      .map((p) => {
        const link = links.find((l) => l.personAId === p.id && l.personBId === row.childPersonId);
        return {
          personId: p.id,
          name: `${p.givenName} ${p.familyName}`,
          personNumber: p.personNumber,
          relationship: link?.type ?? null,
          isCaregiver: link?.isCaregiver ?? false,
          // FD 11 deprivation: the biological or adoptive parents.
          isParent:
            parents.has(p.id) ||
            [
              'parent',
              'biological-parent',
              'biological-mother',
              'biological-father',
              'adoptive-parent',
            ].includes(link?.type ?? ''),
          address: personFacts.find((f) => f.id === p.id)?.address ?? null,
        };
      });
    const placements: PlacementRow[] = [];
    const living = facts.livingArrangements ?? [];
    const overlaps = (s: Date, e: Date | null) =>
      living.some((l) => l.startAt < (e ?? new Date(8.64e15)) && (!l.endAt || l.endAt > s));
    for (const p of facts.placements) {
      const provider = await this.providers.get(tx, p.providerId);
      placements.push({
        kind: 'placement',
        providerId: p.providerId,
        provider: provider.name,
        providerNumber: provider.externalId,
        providerAddress: provider.address ?? null,
        sameAsPlacement: !overlaps(p.startAt, p.endAt),
        setting: p.setting,
        status: p.status,
        startOn: day(p.startAt),
        endOn: p.endAt ? day(p.endAt) : null,
        reimbursable: provider.licenceStatus === 'licensed',
      });
    }
    for (const l of living)
      placements.push({
        kind: 'living',
        providerId: '',
        provider: '',
        providerNumber: null,
        providerAddress: l.address,
        sameAsPlacement: false,
        setting: l.type,
        status: 'active',
        startOn: day(l.startAt),
        endOn: l.endAt ? day(l.endAt) : null,
        reimbursable: false,
      });
    placements.sort((a, b) => a.startOn.localeCompare(b.startOn));
    return {
      facts,
      removedOn,
      exitOn: facts.exitAt ? day(facts.exitAt) : null,
      today,
      orders: await this.court.ordersForChild(tx, row.caseId, row.childPersonId),
      child: {
        id: row.childPersonId,
        name: child ? `${child.givenName} ${child.familyName}` : '',
        personNumber: child?.personNumber ?? '',
        birthDate: child?.birthDate ?? null,
        age: child?.birthDate ? ageOn(child.birthDate, today) : null,
        ageAtRemoval: child?.birthDate ? ageOn(child.birthDate, removedOn) : null,
        usCitizen: childFacts?.usCitizen ?? null,
        safeHaven: childFacts?.safeHavenBaby ?? false,
      },
      household,
      removedFrom: household.filter((h) => h.isCaregiver),
      placements,
      personFacts,
    };
  }
}

/** The placement that decides a period's reimbursability: the latest one overlapping the period. */
export function placementIn(placements: readonly PlacementRow[], start: string, end: string | null): string {
  const overlapping = placements.filter(
    (p) => p.kind !== 'living' && p.startOn <= (end ?? '9999-12-31') && (!p.endOn || p.endOn >= start),
  );
  const last = overlapping[overlapping.length - 1];
  return !last ? 'none' : last.reimbursable ? 'licensed' : 'unlicensed';
}
