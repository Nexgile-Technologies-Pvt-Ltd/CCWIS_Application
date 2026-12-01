import { assistanceDetermination, iveDetermination } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import {
  REMOVAL_LISTENER_BINDING,
  type RemovalListenerBinding,
  SERVICE_CASES,
  type ServiceCases,
  type SubsidyAgreementFact,
} from '../../casework/casework.api.js';
import { COURT_READER, type CourtReader } from '../../court/court.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import {
  PERSON_DIRECTORY,
  PERSON_ELIGIBILITY,
  type PersonDirectory,
  type PersonEligibilityReader,
} from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { PROVIDER_DIRECTORY, type ProviderDirectory } from '../../provider/provider.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { ASSISTANCE_TABLES } from '../eligibility.api.js';
import {
  acaCriteria,
  adoptionCriteria,
  ageOn,
  assistanceRedetCriteria,
  gapCriteria,
} from './ive-assistance-criteria.js';
import { type Criterion, group } from './ive-components.js';

export type AssistanceRow = typeof assistanceDetermination.$inferSelect;
export interface AssistanceEvaluation {
  components: ReturnType<typeof group>;
  outcome: string;
  ruleRefs: string[];
  basis: { rule: string | null; citation: string };
}

/**
 * Gathers what a IV-E adoption or guardianship assistance determination inherits (increment 171;
 * FD 12, FD 13) and evaluates it with the decision tables.
 */
@Injectable()
export class IveAssistanceEvaluator {
  constructor(
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(COURT_READER) private readonly court: CourtReader,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(PERSON_ELIGIBILITY) private readonly eligibility: PersonEligibilityReader,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(REMOVAL_LISTENER_BINDING) private readonly subsidies: RemovalListenerBinding,
  ) {}

  private answers(tx: Tx, id: string | null) {
    return id ? this.responses.get(tx, id).then((r) => r.answers) : Promise.resolve(null);
  }

  /** The birth record the facts come from (FD 12 "Bio case > bio kid"), else the case's child. */
  private bio(row: AssistanceRow) {
    return { caseId: row.bioCaseId ?? row.caseId, childId: row.bioChildPersonId ?? row.childPersonId };
  }

  /**
   * Increment 272 (ADR-014; IVE-AA-16): the child's guardianship or adoption subsidy agreement, on the
   * adoptive identity or the birth record (the agreement moves with the link), newest first; a denied
   * agreement does not count.
   */
  private async subsidyAgreement(
    tx: Tx,
    row: AssistanceRow,
    program: SubsidyAgreementFact['program'],
  ): Promise<SubsidyAgreementFact | null> {
    const ids = [...new Set([row.childPersonId, this.bio(row).childId])];
    const all = (await this.subsidies.subsidyAgreements?.(tx, ids)) ?? [];
    return all.find((a) => a.program === program && a.status !== 'denied') ?? null;
  }

  /** Inherited values the worksheet starts from and may override (FD 12 "Editable"). */
  async inherited(tx: Tx, row: AssistanceRow): Promise<Record<string, unknown>> {
    const bio = this.bio(row);
    const facts = await this.cases.assistanceFacts(tx, bio.caseId, bio.childId);
    const [child] = await this.persons.summaries(tx, [row.childPersonId]);
    const base: Record<string, unknown> = {
      childName: child ? `${child.givenName} ${child.familyName}` : '',
      birthDate: child?.birthDate ?? null,
    };
    if (row.program === 'adoption') {
      const rights = await this.court.parentalRightsForChild(tx, bio.childId);
      const ended = rights.filter((r) =>
        ['terminated', 'relinquished', 'deceased-parent'].includes(r.status),
      );
      // IVE-AA-16: Section A.1's signature dates and Section C's start come from the agreement.
      const agreement = await this.subsidyAgreement(tx, row, 'adoption');
      return {
        ...base,
        ...(agreement
          ? {
              singleParent: agreement.singleParent,
              parent1SignedOn: agreement.signer1SignedOn,
              parent2SignedOn: agreement.singleParent ? null : agreement.signer2SignedOn,
              agencySignedOn: agreement.directorSignedOn,
              assistanceStartOn: agreement.startOn,
            }
          : {}),
        finalizedOn: facts.adoption?.finalisedOn ?? facts.adoption?.breakCourtOrderOn ?? null,
        tprBoth: ended.length >= 2 ? 'yes' : null,
        tpr1On: ended[0]?.effectiveOn ?? null,
        tpr2On: ended[1]?.effectiveOn ?? null,
      };
    }
    const g = facts.guardianship;
    const guardian = g?.guardianProviderId ? await this.providers.get(tx, g.guardianProviderId) : null;
    const tz = await this.calendar.timeZone(tx);
    const fc = await this.fosterCare(tx, bio.childId);
    // Increment 272: the guardians' Agreement Signed Dates come from the guardianship agreement.
    const agreement = await this.subsidyAgreement(tx, row, 'guardianship');
    return {
      ...base,
      primaryAgreementSignedOn: agreement?.signer1SignedOn ?? null,
      secondaryAgreementSignedOn: agreement?.signer2SignedOn ?? null,
      applicationOn: g?.applicationOn ?? null,
      decreeAt: g?.finalisedOn ? `${g.finalisedOn}T00:00` : null,
      latestPlacementOn: facts.latestPlacement
        ? new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(facts.latestPlacement.startAt)
        : null,
      primaryName: guardian?.name ?? null,
      primaryIsRelative: guardian ? (guardian.kin ? 'yes' : 'no') : null,
      removedPursuant: fc ? 'yes' : null,
    };
  }

  /** The child's approved IV-E foster care initial determination (FD 12 Section B.4), if any. */
  private async fosterCare(tx: Tx, childId: string) {
    const [fc] = await tx.db
      .select({ outcome: iveDetermination.outcome, status: iveDetermination.status })
      .from(iveDetermination)
      .where(
        and(
          eq(iveDetermination.childPersonId, childId),
          eq(iveDetermination.periodNo, 0),
          eq(iveDetermination.type, 'foster-care'),
        ),
      );
    return fc?.status === 'approved' ? fc.outcome : null;
  }

  /** The approved Applicable Child Assessment of the child (birth record or adoptive identity). */
  async approvedAca(tx: Tx, row: AssistanceRow) {
    const ids = [...new Set([row.childPersonId, row.bioChildPersonId].filter((x): x is string => !!x))];
    const [aca] = await tx.db
      .select()
      .from(assistanceDetermination)
      .where(
        and(
          inArray(assistanceDetermination.childPersonId, ids),
          eq(assistanceDetermination.kind, 'aca'),
          eq(assistanceDetermination.status, 'approved'),
        ),
      );
    return aca ?? null;
  }

  async evaluate(tx: Tx, row: AssistanceRow): Promise<AssistanceEvaluation> {
    const refs: string[] = [];
    const decide = async (table: string, facts: Record<string, string | number>) => {
      const r = await this.defs.decide(tx, table, facts);
      refs.push(`${r.tableKey}@v${r.tableVersion}`);
      return r;
    };
    const [child] = await this.persons.summaries(tx, [row.childPersonId]);
    const birthDate = child?.birthDate ?? null;
    const worksheet = await this.answers(tx, row.worksheetResponseId);
    let criteria: Criterion[];
    let table: string;
    if (row.kind === 'aca') {
      const aca = await this.answers(tx, row.acaResponseId);
      const signOn = typeof aca?.['agreementSignOn'] === 'string' ? (aca['agreementSignOn'] as string) : null;
      const minAge = signOn
        ? Number(
            (
              await decide(ASSISTANCE_TABLES.applicableAge, {
                agreementDate: Number(signOn.replaceAll('-', '')),
              })
            ).outputs[0]?.['minAge'] ?? -1,
          )
        : null;
      criteria = acaCriteria({ birthDate, aca, minAge });
      table = ASSISTANCE_TABLES.applicability;
      const inputs = Object.fromEntries(criteria.map((c) => [c.key, c.result]));
      const r = await decide(table, inputs);
      return this.result(criteria, r, refs);
    }
    if (row.kind === 'redetermination') {
      const ext = Number(
        (await decide(ASSISTANCE_TABLES.settings, { setting: 'extension-age' })).outputs[0]?.['value'] ?? 21,
      );
      const start = row.periodStart ?? (await this.calendar.today(tx));
      const conditions = await this.eligibility.extendedConditions(
        tx,
        row.childPersonId,
        birthDate,
        await this.calendar.today(tx),
      );
      criteria = assistanceRedetCriteria(birthDate ? ageOn(birthDate, start) : null, ext, conditions);
      table = ASSISTANCE_TABLES.redeterminationOutcome;
    } else if (row.program === 'adoption') {
      const bio = this.bio(row);
      const [facts] = await this.eligibility.eligibilityFacts(tx, [bio.childId]);
      const aca = await this.approvedAca(tx, row);
      criteria = adoptionCriteria({
        worksheet,
        birthDate,
        usCitizen: facts?.usCitizen ?? null,
        inherited: await this.inherited(tx, row),
        applicability: aca?.outcome ?? null,
        aca: aca ? await this.answers(tx, aca.acaResponseId) : null,
        fosterCareOutcome: await this.fosterCare(tx, bio.childId),
      });
      table = ASSISTANCE_TABLES.adoptionOutcome;
    } else {
      criteria = gapCriteria(worksheet, await this.inherited(tx, row));
      table = ASSISTANCE_TABLES.gapOutcome;
    }
    const r = await decide(table, Object.fromEntries(criteria.map((c) => [c.key, c.result])));
    return this.result(criteria, r, refs);
  }

  private result(
    criteria: Criterion[],
    r: { matchedRuleIds: readonly string[]; outputs: readonly Readonly<Record<string, unknown>>[] },
    refs: string[],
  ): AssistanceEvaluation {
    return {
      components: group(criteria),
      outcome: String(r.outputs[0]?.['outcome'] ?? 'incomplete'),
      ruleRefs: [...new Set(refs)],
      basis: { rule: r.matchedRuleIds[0] ?? null, citation: String(r.outputs[0]?.['citation'] ?? '') },
    };
  }
}
