import { ForbiddenError, ValidationError } from '@ccwis/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { type PlacementFact, SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { ageInMonths, childCareAmount, type ChildCareResult } from './child-care.js';

/** The ancillary payment type whose amount is calculated (code table `ancillary-payment-type`). */
export const CHILD_CARE_TYPE = 'child-care';

export interface ChildCareRequest {
  readonly providerType: string;
  readonly unit: string;
  readonly quantity: number;
  readonly region: string;
}

export interface ChildCareCalculation extends ChildCareRequest {
  readonly fromOn: string;
  readonly toOn: string;
  readonly ageMonths: number;
  readonly result: ChildCareResult;
}

/**
 * Child-care calculator (increment 160): the child's age from the person record, the agency's
 * child-care tables, and the pure calculation in `child-care.ts`. Used by a `child-care` ancillary
 * payment request (the server's amount is the one sent for approval) and by the request screen to
 * show the amount and its trace before sending.
 */
@Injectable()
export class ChildCareCalculator {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
  ) {}

  async calculate(
    tx: Tx,
    placement: PlacementFact,
    input: ChildCareRequest & { fromOn: string; toOn: string },
  ): Promise<ChildCareCalculation> {
    await assertCodes(tx, this.codes, [
      { field: 'childCare.providerType', table: 'child-care-provider-type', value: input.providerType },
      { field: 'childCare.unit', table: 'child-care-unit', value: input.unit },
      { field: 'childCare.region', table: 'child-care-region', value: input.region },
    ]);
    const [child] = await this.persons.summaries(tx, [placement.childPersonId]);
    if (!child?.birthDate)
      throw new ValidationError("Record the child's date of birth first.", [
        { field: 'childPersonId', code: 'REQUIRED', message: 'The child has no date of birth' },
      ]);
    const ageMonths = ageInMonths(child.birthDate, input.fromOn);
    const result = childCareAmount(
      { ...input, ageMonths },
      {
        ageBand: await this.defs.rule(tx, 'finance.child-care-age-band'),
        rate: await this.defs.rule(tx, 'finance.child-care-rate'),
        region: await this.defs.rule(tx, 'finance.child-care-region'),
        unit: await this.defs.rule(tx, 'finance.child-care-unit'),
      },
    );
    return {
      providerType: input.providerType,
      unit: input.unit,
      quantity: input.quantity,
      region: input.region,
      fromOn: input.fromOn,
      toOn: input.toOn,
      ageMonths,
      result,
    };
  }

  /** The family worker previews the amount for a placement of their case. */
  preview(
    actor: ActorContext,
    placementId: string,
    input: ChildCareRequest & { fromOn: string; toOn: string },
    caps: readonly string[],
  ) {
    return this.uow.run(actor, async (tx) => {
      const placement = await this.cases.placement(tx, placementId);
      const ctx = await this.cases.context(tx, placement.caseId);
      if (!caps.includes('finance.ancillary.use') || ctx.familyWorkerId !== actor.userId)
        throw new ForbiddenError('Only the family worker of this case calculates child care.');
      return this.calculate(tx, placement, input);
    });
  }
}
