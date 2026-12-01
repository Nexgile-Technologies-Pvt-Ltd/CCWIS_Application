import { ValidationError } from '@ccwis/contracts';
import { Inject, Injectable } from '@nestjs/common';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { IVE_TABLES } from '../eligibility.api.js';
import { deemIncome, type DeemedIncomeResult, type Household } from './deemed-income.js';

/**
 * The deemed income calculation of the IV-E AFDC-relatedness worksheet (increment 160): loads the
 * agency's current tables and runs the pure calculation (`deemed-income.ts`).
 */
@Injectable()
export class DeemingCalculator {
  constructor(
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
  ) {}

  async calculate(tx: Tx, household: Household): Promise<DeemedIncomeResult> {
    return deemIncome(household, {
      rules: await this.defs.rule(tx, IVE_TABLES.incomeRules),
      treatment: await this.defs.rule(tx, IVE_TABLES.memberTreatment),
      frequency: await this.defs.rule(tx, IVE_TABLES.incomeFrequency),
      needStandard: await this.defs.rule(tx, IVE_TABLES.needStandard),
    });
  }

  /** Every role, source and frequency is a value of its code table. */
  async check(tx: Tx, household: Household): Promise<void> {
    const problems: { field: string; code: string; message: string }[] = [];
    const allowed = {
      role: new Set(await this.codes.keys(tx, 'afdc-member-role')),
      source: new Set(await this.codes.keys(tx, 'income-source')),
      frequency: new Set(await this.codes.keys(tx, 'income-frequency')),
      // Increment 170: verification, disregard and asset type of the CJAMS income and asset rows.
      verification: new Set(await this.codes.keys(tx, 'ive-income-verification')),
      disregard: new Set(await this.codes.keys(tx, 'ive-income-disregard')),
      assetType: new Set(await this.codes.keys(tx, 'ive-asset-type')),
      dataSource: new Set(await this.codes.keys(tx, 'ive-income-data-source')),
      state: new Set(await this.codes.keys(tx, 'us-state')),
    };
    const coded = (field: string, set: Set<string>, value: string | null | undefined) => {
      if (value && !set.has(value))
        problems.push({ field, code: 'INVALID', message: `Unknown value ${value}` });
    };
    household.members.forEach((m, i) => {
      if (!allowed.role.has(m.role))
        problems.push({ field: `members.${i}.role`, code: 'INVALID', message: `Unknown role ${m.role}` });
      m.incomes.forEach((x, j) => {
        if (!allowed.source.has(x.source))
          problems.push({
            field: `members.${i}.incomes.${j}.source`,
            code: 'INVALID',
            message: 'Unknown source',
          });
        if (!allowed.frequency.has(x.frequency))
          problems.push({
            field: `members.${i}.incomes.${j}.frequency`,
            code: 'INVALID',
            message: 'Unknown frequency',
          });
        coded(`members.${i}.incomes.${j}.verification`, allowed.verification, x.verification);
        coded(`members.${i}.incomes.${j}.disregard`, allowed.disregard, x.disregard);
        coded(`members.${i}.incomes.${j}.dataSource`, allowed.dataSource, x.dataSource);
      });
      (m.assets ?? []).forEach((x, j) => {
        coded(`members.${i}.assets.${j}.type`, allowed.assetType, x.type);
        coded(`members.${i}.assets.${j}.verification`, allowed.verification, x.verification);
        coded(`members.${i}.assets.${j}.disregard`, allowed.disregard, x.disregard);
        coded(`members.${i}.assets.${j}.state`, allowed.state, x.state);
      });
    });
    if (new Set(household.members.map((m) => m.key)).size !== household.members.length)
      problems.push({ field: 'members', code: 'INVALID', message: 'Each member needs its own key' });
    if (problems.length) throw new ValidationError('Check the household.', problems);
  }
}
