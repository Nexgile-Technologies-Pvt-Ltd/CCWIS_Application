import { Body, Controller, Get, Headers, Inject, Param, ParseUUIDPipe, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { assertVersion, parseIfMatch, parseBody } from '../../../common/zod-body.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { PROVIDER_DIRECTORY, type ProviderDirectory } from '../../provider/provider.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { assertCanRead, loadCase } from './casework.store.js';
import { rankProviders } from './placement-matching.js';
import { RemovalService } from './removal.service.js';
import { loadRemoval, saveRemoval } from './removal.store.js';
import { validatedForm } from './validated-form.js';

const NEEDS_FORM = 'casework.placement-needs';
const NeedsBody = z.object({
  answers: z.record(z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(z.string())])),
});

const text = z.string().trim().max(100).optional();
const age = z.coerce.number().int().min(0).max(21).optional();
/** Increment 189 (OOH-28; MAP r236-251): the CJAMS Search Provider criteria, as query parameters. */
const SearchQuery = z.object({
  sector: z.enum(['public', 'private']).optional(),
  firstName: text,
  middleName: text,
  lastName: text,
  providerName: text,
  childCharacteristic: text,
  structure: text,
  // Increment 250 (spec part B, B6): Placement Structure, Agency office and Choose Age.
  placementStructure: text,
  localDepartment: text,
  agencyOffice: text,
  bundledService: text,
  zip: z.string().trim().max(10).optional(),
  providerId: text,
  youngestAge: age,
  oldestAge: age,
  gender: text,
  age,
});

/**
 * Increment 250 (B6): the Search Provider result row: the grid's SELECT / PROVIDER ID / PROVIDER
 * NAME / PROGRAM NAME / PREFERRED / VACANCY / PLACEMENT STRUCTURE / PROVIDER CATEGORY / ACTION, the
 * PLACEMENT DETAILS of the Add Provider form, and the conditions with the B6 messages.
 */
function resultRow(r: Awaited<ReturnType<typeof rankProviders>>[number]) {
  const p = r.provider;
  return {
    providerId: p.id,
    externalId: p.externalId,
    name: p.name,
    type: p.type,
    county: p.county,
    address: p.address,
    available: r.available,
    eligible: r.eligible,
    selectable: r.selectable,
    conditions: r.conditions,
    programName: p.programName,
    preferred: p.preferred,
    vacancy: r.available,
    placementStructures: p.placementStructures,
    category: p.category,
    sector: p.sector,
    agencyOffice: p.agencyOffice,
    kin: p.kin,
    phone: p.phone,
    organizationName: p.organizationName,
    primaryWorker: p.primaryWorker,
  };
}

/** The child's placement needs and the ranked providers (MN placement matching; increment 23). */
@Controller('casework/removals/:removalId')
export class PlacementMatchController {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly removals: RemovalService,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
  ) {}

  @Get('placement-matches')
  @RequirePermission('casework.case.read', 'read')
  matches(
    @Param('removalId', ParseUUIDPipe) removalId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.uow.run(a, async (tx) => {
      const removal = await loadRemoval(tx, removalId);
      await assertCanRead(tx, await loadCase(tx, removal.caseId), a, capabilitiesOf(p.permissions));
      const all = await this.providers.list(tx);
      const ranked = await rankProviders(tx, this.defs, all, {
        childPersonIds: [removal.childPersonId],
        kinship: await this.providers.kinshipChildren(
          tx,
          all.filter((x) => x.kin).map((x) => x.id),
        ),
      });
      return {
        version: removal.version,
        needs: removal.needsResponseId
          ? (await this.responses.get(tx, removal.needsResponseId)).answers
          : null,
        matches: ranked.map((r) => ({
          providerId: r.provider.id,
          name: r.provider.name,
          type: r.provider.type,
          licenceStatus: r.provider.licenceStatus,
          county: r.provider.county,
          capacity: r.provider.capacity,
          occupied: r.occupied,
          available: r.available,
          kin: r.kin,
          eligible: r.eligible,
          selectable: r.selectable,
          conditions: r.conditions,
        })),
      };
    });
  }

  /**
   * Increment 189 (OOH-28): the CJAMS Search Provider beside the ranked match: the providers meeting
   * the criteria, ranked the same way (those that can take the child first).
   */
  @Get('provider-search')
  @RequirePermission('casework.case.read', 'read')
  search(
    @Param('removalId', ParseUUIDPipe) removalId: string,
    @Query() q: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const criteria = parseBody(SearchQuery, q);
    return this.uow.run(a, async (tx) => {
      const removal = await loadRemoval(tx, removalId);
      await assertCanRead(tx, await loadCase(tx, removal.caseId), a, capabilitiesOf(p.permissions));
      const found = this.providers.search
        ? await this.providers.search(tx, criteria)
        : await this.providers.list(tx);
      const ranked = await rankProviders(tx, this.defs, found, {
        childPersonIds: [removal.childPersonId],
        kinship: await this.providers.kinshipChildren(
          tx,
          found.filter((x) => x.kin).map((x) => x.id),
        ),
      });
      // Increment 250 (B6 PREFERRED): preferred providers first among those equally placeable.
      return ranked
        .map((r, i) => ({ r, i }))
        .sort(
          (x, y) =>
            Number(y.r.eligible) - Number(x.r.eligible) ||
            Number(y.r.selectable) - Number(x.r.selectable) ||
            Number(y.r.provider.preferred) - Number(x.r.provider.preferred) ||
            x.i - y.i,
        )
        .map(({ r }) => resultRow(r));
    });
  }

  /**
   * Increment 250 (B6 Add Provider): the read-only PLACEMENT DETAILS of one provider for this
   * removal's child, with its vacancy and the conditions (the vacancy and kinship messages) that
   * Send for approval would refuse.
   */
  @Get('provider-search/:providerId')
  @RequirePermission('casework.case.read', 'read')
  details(
    @Param('removalId', ParseUUIDPipe) removalId: string,
    @Param('providerId', ParseUUIDPipe) providerId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.uow.run(a, async (tx) => {
      const removal = await loadRemoval(tx, removalId);
      await assertCanRead(tx, await loadCase(tx, removal.caseId), a, capabilitiesOf(p.permissions));
      const provider = await this.providers.get(tx, providerId);
      const [ranked] = await rankProviders(tx, this.defs, [provider], {
        childPersonIds: [removal.childPersonId],
        kinship: await this.providers.kinshipChildren(tx, provider.kin ? [provider.id] : []),
      });
      return resultRow(ranked!);
    });
  }

  @Put('needs')
  @RequirePermission('casework.case.use', 'use')
  needs(
    @Param('removalId', ParseUUIDPipe) removalId: string,
    @Body() b: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const { answers } = parseBody(NeedsBody, b);
    const expected = parseIfMatch(ifMatch);
    return this.removals.editable(
      a,
      removalId,
      capabilitiesOf(p.permissions),
      ['draft', 'submitted', 'returned', 'in-care'],
      async (tx, removal) => {
        // Increment 132 (F4 phase 1): an optional If-Match with the removal's version.
        assertVersion(removal.version, expected, 'removal');
        const { definition, version } = await validatedForm(tx, this.defs, this.codes, NEEDS_FORM, answers);
        const responseId = await this.responses.save(tx, {
          formKey: definition.key,
          formVersion: version,
          subjectType: 'casework.removal',
          subjectId: removalId,
          answers,
        });
        await saveRemoval(tx, removal, { needsResponseId: responseId });
        await tx.audit({
          action: 'casework.placement-needs-saved',
          entityType: SERVICE_CASE_RECORD,
          entityId: removal.caseId,
          after: { removalId, form: `${definition.key}@v${version}` },
        });
        return { needs: answers };
      },
    );
  }
}
