import { InvalidTransitionError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { adoption } from '@ccwis/db';
import type { FormResponse } from '@ccwis/engine-forms';
import { Body, Controller, Get, Inject, Injectable, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import {
  capabilitiesOf,
  RequirePermission,
  USER_DIRECTORY,
  type UserDirectory,
} from '../../authz/authz.api.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { PROVIDER_DIRECTORY, type ProviderDirectory } from '../../provider/provider.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { type AdoptionRow, currentPlacement, stepOn } from './adoption-checks.js';
import { goalIn } from './adoption-planning.js';
import { AdoptionPlanningView } from './adoption-planning-view.js';
import {
  assertStopOpen,
  rightsOf,
  savedRecommendation,
  stopStates,
  type StopsDeps,
  TPR_FORM,
  TPR_SUBJECT,
  tprItems,
} from './adoption-stops.js';
import { BreakLinkView } from './break-link-view.js';
import { CaseMembersService } from './case-members.js';
import { assertCanRead, assertFamilyWorker, loadCase, SEALED_READ } from './casework.store.js';
import { CourtLink } from './court-link.js';
import { RemovalListeners } from './removal-listeners.js';
import { validatedForm } from './validated-form.js';

const DAY = 86_400_000;
/** The product's extra adoption steps the page lists (decision Q12), with their setting rows. */
const EXTRA_STEPS: readonly (readonly [string, string])[] = [
  ['step-diligent-search', 'Diligent relative search'],
  ['step-matching-review', 'Matching review'],
  ['step-home-study', 'Home study of the family'],
  ['step-supervision-period', 'Supervision period in the pre-adoptive home'],
  ['step-post-placement-visits', 'Post-placement visits'],
  ['step-icpc', 'ICPC approval of an interstate adoptive placement'],
];

/** The message after the TPR recommendation is saved (ADP1-30). */
export const TPR_RECOMMENDED = 'TPR recommended successfully.';
const REASON_MESSAGE = 'Please enter Reason for Recommendation';

/**
 * Increment 280 (ADP1-13, ADP1-30…ADP1-34, ADP2-32, ADP2-33, ADP3-22, ADP4-21, ADP4-33): the adoption
 * planning page. One read gives the stops in the video's order (`casework.adoption-stop-order`) with
 * done and locked, the TPR recommendation (its items from the records, its saved answers), the parents
 * with their parental rights, the pre-adoptive placement and the pending approvals for the rail. The
 * TPR recommendation is saved once, only when the four starred items hold, and is then read-only. When
 * it says a parent is unknown, the worker adds an "Unknown parent" to the case for the TPR stop.
 */
@Injectable()
export class AdoptionStepperService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly court: CourtLink,
    private readonly members: CaseMembersService,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    private readonly planning: AdoptionPlanningView,
    private readonly subsidies: RemovalListeners,
    private readonly breakLink: BreakLinkView,
  ) {}

  private get deps(): StopsDeps {
    // Increment 282: the subsidy stop reads the adoption subsidy agreement (finance) through the sources.
    return { defs: this.defs, court: this.court, responses: this.responses, subsidies: this.subsidies };
  }

  view(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id);
      const c = await loadCase(tx, row.caseId);
      await assertCanRead(tx, c, actor, caps);
      // Once the adoption case is created the adoption belongs to the sealed record (Q29-2; 283).
      if (row.adoptionCaseId && !caps.includes(SEALED_READ)) throw new NotFoundError('Adoption not found');
      const saved = await savedRecommendation(tx, this.responses, row.id);
      const rights = await rightsOf(tx, this.court, row);
      const people = await this.persons.summaries(tx, [row.childPersonId, ...rights.parents]);
      const name = (pid: string) => {
        const p = people.find((x) => x.id === pid);
        return p ? `${p.givenName} ${p.familyName}` : 'Unknown person';
      };
      // Increment 282: the adoption subsidy agreement (finance) for the rail and the pending approvals.
      const subsidy = (await this.subsidies.subsidyAgreements(tx, [row.childPersonId])).find(
        (a) => a.program === 'adoption' && a.caseId === row.caseId,
      );
      const names = saved ? await this.users.names(tx, [saved.completedBy]) : {};
      const canWork =
        c.status === 'open' &&
        !c.sealedAt &&
        c.familyWorkerId === actor.userId &&
        caps.includes('casework.case.use') &&
        !['finalised', 'withdrawn'].includes(row.status);
      return {
        id: row.id,
        version: row.version,
        caseId: row.caseId,
        caseNumber: c.caseNumber,
        childPersonId: row.childPersonId,
        status: row.status,
        disclosureStatus: row.disclosureStatus,
        breakStatus: row.breakStatus,
        finalisedOn: row.finalisedOn,
        canWork,
        stops: await stopStates(tx, this.deps, row),
        tprRecommendation: {
          saved: Boolean(saved),
          savedAt: saved?.completedAt ?? null,
          savedByName: saved ? (names[saved.completedBy] ?? 'Unknown user') : null,
          answers: saved?.answers ?? null,
          items: await tprItems(tx, this.deps, row, goalIn),
        },
        unknownParentPersonId: row.unknownParentPersonId,
        parents: rights.parents.map((pid) => {
          const r = rights.rights.find((x) => x.parentPersonId === pid);
          return {
            personId: pid,
            name: name(pid),
            unknown: pid === row.unknownParentPersonId,
            rights: r ? { status: r.status, effectiveOn: r.effectiveOn ?? null, appealed: r.appealed } : null,
          };
        }),
        legallyFree: rights.legallyFree,
        legallyFreeOn: rights.legallyFreeOn,
        placement: await this.placement(tx, row),
        pendingApprovals: [
          ...(row.disclosureStatus === 'submitted'
            ? [
                {
                  kind: 'casework.adoption-disclosure',
                  // Increment 281 (ADP3-16): the planning approval.
                  label: 'Adoption checklist review',
                  stop: 'adoption-planning',
                },
              ]
            : []),
          ...(row.breakStatus === 'submitted'
            ? [{ kind: 'casework.break-the-link', label: 'Break the link', stop: 'break-the-link' }]
            : []),
          ...(subsidy?.status === 'review'
            ? [
                {
                  kind: 'finance.subsidy-agreement',
                  label: 'Adoption subsidy agreement review',
                  stop: 'adoption-subsidy',
                },
              ]
            : []),
        ],
        extraSteps: await Promise.all(
          EXTRA_STEPS.map(async ([key, label]) => ({ key, label, on: await stepOn(tx, this.defs, key) })),
        ),
        // Increment 282: the adoption subsidy agreement in brief (the rail).
        subsidy: subsidy
          ? {
              id: subsidy.id,
              status: subsidy.status,
              agreementType: subsidy.agreementType,
              startOn: subsidy.startOn,
              endOn: subsidy.endOn,
            }
          : null,
        // Increment 281: the planning sub-steps and the planning approval.
        planning: await this.planning.view(tx, row, canWork, { userId: actor.userId, caps }),
        // Increment 283: the Break the link stop, one view for the worker and the supervisor (D10).
        breakLink: await this.breakLink.view(tx, row, c, { userId: actor.userId, caps }),
      };
    });
  }

  /** Saves the TPR recommendation once (ADP1-30): the four starred items and the reason are needed. */
  saveRecommendation(actor: ActorContext, id: string, answers: FormResponse, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id);
      assertFamilyWorker(await loadCase(tx, row.caseId), actor.userId, caps);
      this.assertOpen(row);
      if (await savedRecommendation(tx, this.responses, row.id))
        throw new InvalidTransitionError('The TPR recommendation is saved and can no longer be changed.');
      const items = await tprItems(tx, this.deps, row, goalIn);
      const problems = items
        .filter((i) => !i.met)
        .map((i) => ({ field: i.key, code: 'NOT_MET', message: i.message }));
      if (!answers['recommendationReason'])
        problems.push({ field: 'recommendationReason', code: 'REQUIRED', message: REASON_MESSAGE });
      if (problems.length) throw new ValidationError(problems[0]!.message, problems);
      const { definition, version } = await validatedForm(tx, this.defs, this.codes, TPR_FORM, answers);
      await this.responses.save(tx, {
        formKey: definition.key,
        formVersion: version,
        subjectType: TPR_SUBJECT,
        subjectId: row.id,
        answers,
      });
      await tx.audit({
        action: 'casework.adoption-tpr-recommended',
        entityType: SERVICE_CASE_RECORD,
        entityId: row.caseId,
        after: { adoptionId: row.id, reason: answers['recommendationReason'] ?? null },
      });
      return { id: row.id, message: TPR_RECOMMENDED };
    });
  }

  /**
   * ADP1-33: adds an "Unknown parent" to the case (role parent) so the TPR stop can record that
   * parent's rights. Only when the saved TPR recommendation says the information for either parent is
   * unknown, and once per adoption.
   */
  addUnknownParent(actor: ActorContext, id: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id);
      const c = await loadCase(tx, row.caseId);
      assertFamilyWorker(c, actor.userId, caps);
      this.assertOpen(row);
      await assertStopOpen(tx, this.deps, row, 'termination-of-parental-rights');
      const saved = await savedRecommendation(tx, this.responses, row.id);
      if (saved?.answers['parentUnknown'] !== true)
        throw new ValidationError(
          'The TPR recommendation does not say that the information for either parent is unknown.',
        );
      if (row.unknownParentPersonId)
        throw new InvalidTransitionError('The unknown parent is already on the case.');
      const person = await this.persons.register(tx, {
        givenName: 'Unknown',
        familyName: 'parent',
        birthDate: null,
        reason: 'Unknown parent for the termination of parental rights (adoption planning).',
      });
      await this.members.addIn(tx, c, { personId: person.id, roles: ['parent'] });
      const [updated] = await tx.db
        .update(adoption)
        .set({
          unknownParentPersonId: person.id,
          version: row.version + 1,
          updatedBy: actor.userId,
          updatedAt: tx.now,
        })
        .where(and(eq(adoption.id, row.id), eq(adoption.version, row.version)))
        .returning();
      if (!updated) throw new InvalidTransitionError('The adoption changed; reload and try again.');
      await tx.audit({
        action: 'casework.adoption-unknown-parent-added',
        entityType: SERVICE_CASE_RECORD,
        entityId: row.caseId,
        after: { adoptionId: row.id, personId: person.id },
      });
      return { id: row.id, personId: person.id };
    });
  }

  /**
   * Increment 281 (ADP1-39, ADP2-2): the Provider Search of "Add emotional ties": the providers meeting
   * the criteria, one row per placement structure each is approved for (the same provider shows once
   * per structure, as in the video). Read access to the case is enough.
   */
  tieProviders(actor: ActorContext, id: string, criteria: TieSearch, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const row = await this.load(tx, id);
      await assertCanRead(tx, await loadCase(tx, row.caseId), actor, caps);
      const found = this.providers.search
        ? await this.providers.search(tx, criteria)
        : await this.providers.list(tx);
      return found.flatMap((p) =>
        (p.placementStructures.length ? p.placementStructures : [null]).map((structure) => ({
          providerId: p.id,
          externalId: p.externalId,
          name: p.name,
          vacancy: p.capacity,
          placementStructure: structure,
          category: p.category,
        })),
      );
    });
  }

  /** The child's current approved placement, whether it is the pre-adoptive home, and since when. */
  private async placement(tx: Tx, row: AdoptionRow) {
    const p = await currentPlacement(tx, row.caseId, row.childPersonId);
    if (!p) return null;
    const provider = await this.providers.get(tx, p.providerRefId).catch(() => null);
    const days = Math.max(0, Math.floor((tx.now.getTime() - p.startAt.getTime()) / DAY));
    return {
      providerName: provider?.name ?? null,
      preAdoptive: p.setting === 'pre-adoptive-home',
      startOn: p.startAt.toISOString().slice(0, 10),
      // Whole months in the placement (30.44-day months), for "placed 6 months" at a glance.
      months: Math.floor(days / 30.44),
    };
  }

  private assertOpen(row: AdoptionRow): void {
    if (['finalised', 'withdrawn'].includes(row.status))
      throw new InvalidTransitionError('This adoption is closed.');
  }

  private async load(tx: Tx, id: string): Promise<AdoptionRow> {
    const [row] = await tx.db.select().from(adoption).where(eq(adoption.id, id));
    if (!row) throw new NotFoundError('Adoption not found');
    return row;
  }
}

const RecommendationBody = z.object({
  answers: z.object({
    inCare15of22: z.boolean().optional(),
    parentUnknown: z.boolean().optional(),
    recommendationReason: z
      .string()
      .regex(/^[a-z][a-z0-9-]*$/)
      .nullable()
      .optional(),
  }),
});

const text = z.string().trim().max(100).optional();
/** Increment 281: the criteria of the emotional ties' provider search (ADP1-39). */
const TieSearchQuery = z.object({
  firstName: text,
  middleName: text,
  lastName: text,
  providerName: text,
  providerId: text,
  placementStructure: z
    .string()
    .regex(/^[a-z][a-z0-9-]*$/)
    .optional(),
  zip: z.string().trim().max(10).optional(),
});
type TieSearch = z.infer<typeof TieSearchQuery>;

/** Increment 280: the adoption planning page's routes. */
@Controller('casework')
export class AdoptionStepperController {
  constructor(private readonly service: AdoptionStepperService) {}

  @Get('adoptions/:adoptionId/stepper')
  @RequirePermission('casework.case.read', 'read')
  view(
    @Param('adoptionId', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.service.view(a, id, capabilitiesOf(p.permissions));
  }

  /** Increment 281 (ADP1-39): the provider search of "Add emotional ties". */
  @Get('adoptions/:adoptionId/tie-providers')
  @RequirePermission('casework.case.read', 'read')
  tieProviders(
    @Param('adoptionId', ParseUUIDPipe) id: string,
    @Query() q: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const criteria = parseBody(TieSearchQuery, q);
    return this.service.tieProviders(a, id, criteria, capabilitiesOf(p.permissions));
  }

  @Post('adoptions/:adoptionId/tpr-recommendation')
  @RequirePermission('casework.case.use', 'use')
  recommend(
    @Param('adoptionId', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const answers = parseBody(RecommendationBody, b).answers as FormResponse;
    return this.service.saveRecommendation(a, id, answers, capabilitiesOf(p.permissions));
  }

  @Post('adoptions/:adoptionId/unknown-parent')
  @RequirePermission('casework.case.use', 'use')
  unknownParent(
    @Param('adoptionId', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.service.addUnknownParent(a, id, capabilitiesOf(p.permissions));
  }
}
