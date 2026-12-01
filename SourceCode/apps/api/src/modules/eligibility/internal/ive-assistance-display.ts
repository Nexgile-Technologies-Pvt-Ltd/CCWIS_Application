import { iveDetermination } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { COURT_READER, type CourtReader } from '../../court/court.api.js';
import {
  PERSON_DIRECTORY,
  PERSON_ELIGIBILITY,
  type PersonDirectory,
  type PersonEligibilityReader,
} from '../../person/person.api.js';
import {
  anchorLevel,
  ORG_UNITS,
  type OrgUnitReader,
  placeOf,
  TENANT_CALENDAR,
  type TenantCalendar,
} from '../../platform/platform.api.js';
import { PROVIDER_DIRECTORY, type ProviderDirectory } from '../../provider/provider.api.js';
import type { AssistanceRow } from './ive-assistance-evaluator.js';

type Component = { key: string; result: string };
const ENDED = ['terminated', 'relinquished'];

/**
 * Increment 183: what the IV-E adoption and guardianship assistance pages show beside the worksheet
 * (re-walk IVE-AA-4, AA-13, AA-24, AA-25, AA-31, AA-32, GAP-3): the identifying / client information
 * block (FD 12 img6, FD 13 img5, FD 12 img4), Section B 4 inherited from the birth child's IV-E foster
 * care episode (FD 12 img1), Section C (FD 12 img10) and the 18–21 detail lists (FD 12 img15).
 * Display only: the decision tables read the same facts through the evaluator.
 */
@Injectable()
export class IveAssistanceDisplay {
  constructor(
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(COURT_READER) private readonly court: CourtReader,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(PERSON_ELIGIBILITY) private readonly eligibility: PersonEligibilityReader,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
    @Inject(ORG_UNITS) private readonly units: OrgUnitReader,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
  ) {}

  /** The county the case belongs to (the unit at the agency's anchor level), per case. */
  async jurisdictions(tx: Tx, orgUnitIds: readonly (string | null)[]): Promise<Map<string, string | null>> {
    const all = await this.units.all(tx);
    const anchor = anchorLevel(await this.units.levels(tx));
    return new Map(
      [...new Set(orgUnitIds.filter((x): x is string => !!x))].map((id) => [
        id,
        placeOf(all, id, anchor).county,
      ]),
    );
  }

  /** Identifying information (adoption) or client information (guardianship, 18–21). */
  async identity(tx: Tx, row: AssistanceRow, agencyName: string) {
    const [child] = await this.persons.summaries(tx, [row.childPersonId]);
    const ctx = await this.cases.context(tx, row.caseId);
    const jurisdiction = (await this.jurisdictions(tx, [ctx.orgUnitId])).get(ctx.orgUnitId ?? '') ?? null;
    const facts = await this.cases.assistanceFacts(tx, row.caseId, row.childPersonId);
    const bioFacts = row.bioCaseId
      ? await this.cases.assistanceFacts(tx, row.bioCaseId, row.bioChildPersonId ?? row.childPersonId)
      : facts;
    const provider = async (id: string | null | undefined) => {
      if (!id) return null;
      const p = await this.providers.get(tx, id);
      return { name: p.name, providerId: p.externalId };
    };
    // FD 12 img6 "Name Of Adoptive Parent 1/2": the case members recorded as the child's adoptive parents.
    const memberIds = ctx.members.map((m) => m.personId).filter((id) => id !== row.childPersonId);
    const links = memberIds.length
      ? await this.persons.relationshipsAmong(tx, [row.childPersonId, ...memberIds])
      : [];
    const parentIds = links
      .filter((l) => l.personBId === row.childPersonId && l.type === 'adoptive-parent')
      .map((l) => l.personAId);
    const parents = parentIds.length ? await this.persons.summaries(tx, parentIds) : [];
    const adoption = facts.adoption ?? bioFacts.adoption;
    const guardianship = facts.guardianship ?? bioFacts.guardianship;
    return {
      createdOn: row.createdAt.toISOString(),
      agency: agencyName,
      jurisdiction,
      county: child?.county ?? null,
      birthDate: child?.birthDate ?? null,
      gender: child?.sex ?? null,
      caseNumber: ctx.caseNumber,
      adoptiveParents: parents.map((p) => ({
        name: `${p.givenName} ${p.familyName}`,
        personNumber: p.personNumber,
      })),
      adoptiveProvider: row.program === 'adoption' ? await provider(adoption?.adoptiveProviderId) : null,
      guardian: row.program === 'guardianship' ? await provider(guardianship?.guardianProviderId) : null,
      decreeOn:
        row.program === 'adoption'
          ? (adoption?.finalisedOn ?? adoption?.breakCourtOrderOn ?? null)
          : (guardianship?.finalisedOn ?? null),
      fosterCare: row.program === 'adoption' ? await this.fosterCareRef(tx, row) : null,
    };
  }

  /** The birth child's IV-E foster care initial determination, named by its removal and outcome. */
  private async fosterCare(tx: Tx, row: AssistanceRow) {
    const childId = row.bioChildPersonId ?? row.childPersonId;
    const [fc] = await tx.db
      .select()
      .from(iveDetermination)
      .where(
        and(
          eq(iveDetermination.childPersonId, childId),
          eq(iveDetermination.periodNo, 0),
          eq(iveDetermination.type, 'foster-care'),
        ),
      );
    return fc ?? null;
  }

  private async fosterCareRef(tx: Tx, row: AssistanceRow) {
    const fc = await this.fosterCare(tx, row);
    if (!fc) return null;
    const removal = await this.cases.removalFacts(tx, fc.removalEpisodeId);
    return {
      removedOn: await this.day(tx, removal.removedAt),
      status: fc.status,
      outcome: fc.outcome,
    };
  }

  private async day(tx: Tx, d: Date): Promise<string> {
    const tz = await this.calendar.timeZone(tx);
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(d);
  }

  /** FD 12 Section B 4 "AFDC Eligible": inherited from the birth child's IV-E foster care episode. */
  async sectionB4(tx: Tx, row: AssistanceRow) {
    const fc = await this.fosterCare(tx, row);
    if (!fc) return null;
    const removal = await this.cases.removalFacts(tx, fc.removalEpisodeId);
    const orders = await this.court.ordersForChild(tx, removal.caseId, removal.childPersonId);
    const ctw = orders.find((o) => o.contraryToWelfare === true);
    const components = (Array.isArray(fc.components) ? fc.components : []) as Component[];
    const result = (...keys: string[]) => {
      const mine = components.filter((c) => keys.includes(c.key));
      if (!mine.length) return null;
      if (mine.some((c) => c.result === 'fail')) return 'no';
      return mine.every((c) => c.result === 'pass') ? 'yes' : null;
    };
    const voluntary = removal.manner === 'voluntary';
    return {
      approved: fc.status === 'approved',
      removalCourtOrderOn: voluntary ? null : (ctw?.orderedOn ?? null),
      vpaRemovalOn: voluntary ? await this.day(tx, removal.removedAt) : null,
      removedFromRelative: result('removal-home'),
      deprived: result('deprivation'),
      incomeAndResources: result('income-summary', 'assets'),
      afdcMet: fc.outcome ? (fc.outcome.startsWith('eligible') ? 'yes' : 'no') : null,
      incomeAndAssetsMet: result('income-summary', 'assets'),
    };
  }

  /** FD 12 Section C: the ACA date and status, the decree date (start date is on the worksheet). */
  sectionC(aca: AssistanceRow | null, decreeOn: string | null) {
    return {
      acaDate: aca
        ? (aca.resubmissionSignedOn ?? aca.caseworkerSignedOn ?? aca.createdAt.toISOString().slice(0, 10))
        : null,
      acaStatus: aca?.status === 'approved' ? aca.outcome : null,
      decreeOn,
    };
  }

  /** FD 12 img15: the Person › Health, Education and Employment records the 18–21 rule reads. */
  async extendedDetails(tx: Tx, row: AssistanceRow) {
    const [child] = await this.persons.summaries(tx, [row.childPersonId]);
    const view = await this.eligibility.extendedConditions(
      tx,
      row.childPersonId,
      child?.birthDate ?? null,
      await this.calendar.today(tx),
    );
    return view?.details ?? null;
  }

  /** The case worker who sent the ACA and who resubmitted it (mapping rows 372–378). */
  async caseworkers(tx: Tx, row: AssistanceRow) {
    const names = await this.users.names(tx, [row.createdBy, row.resubmittedBy ?? ''].filter(Boolean));
    return {
      caseworker: {
        name: names[row.createdBy] ?? '',
        signedOn: row.caseworkerSignedOn,
        signature: row.caseworkerSignature,
      },
      resubmission: row.resubmittedBy
        ? {
            name: names[row.resubmittedBy] ?? '',
            signedOn: row.resubmissionSignedOn,
            signature: row.resubmissionSignature,
          }
        : null,
    };
  }

  /** The latest recorded termination or relinquishment of the child's parental rights. */
  async tprOn(tx: Tx, childPersonId: string): Promise<string | null> {
    const rights = await this.court.parentalRightsForChild(tx, childPersonId);
    const ended = rights
      .filter((r) => ENDED.includes(r.status))
      .map((r) => r.effectiveOn)
      .sort();
    return ended[ended.length - 1] ?? null;
  }
}
