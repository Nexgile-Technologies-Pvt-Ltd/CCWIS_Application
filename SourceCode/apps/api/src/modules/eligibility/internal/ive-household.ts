import { Body, Controller, Get, Headers, Inject, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { IveInherited } from './ive-inherited.js';
import { z } from 'zod';
import { parseBody, parseIfMatch, assertVersion } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import {
  capabilitiesOf,
  RequirePermission,
  USER_DIRECTORY,
  type UserDirectory,
} from '../../authz/authz.api.js';
import {
  CurrentActor,
  CurrentPrincipal,
  type Principal,
  TENANT_CALENDAR,
  type TenantCalendar,
} from '../../platform/platform.api.js';
import { IVE_RECORD } from '../eligibility.api.js';
import { DeemingCalculator } from './deeming-calculator.js';
import type { Household } from './deemed-income.js';
import { stampHousehold } from './ive-household-stamp.js';
import { IveService } from './ive.service.js';

const code = z.string().regex(/^[a-z][a-z0-9-]*$/);
const cents = z.number().int().min(0).max(100_000_000);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const text = (max: number) => z.string().trim().max(max).nullable().optional();
/** Increment 183: the entry stamp; the server keeps only stamps it made (ive-household-stamp.ts). */
const stamp = { enteredOn: day.nullable().optional(), enteredBy: text(200) };
export const HouseholdBody = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  receivedAfdcRecently: z.boolean().optional(),
  members: z
    .array(
      z.object({
        key: z.string().trim().min(1).max(40),
        label: z.string().trim().min(1).max(120),
        role: code,
        inUnit: z.boolean(),
        fullTimeStudent: z.boolean().optional(),
        incomes: z
          .array(
            z.object({
              source: code,
              earned: z.boolean(),
              frequency: code,
              amountCents: cents,
              // Increment 170 (CJAMS Add Income, FD 11 img4): verification is required there.
              startOn: day.nullable().optional(),
              endOn: day.nullable().optional(),
              verification: code,
              disregard: code.nullable().optional(),
              note: z.string().trim().max(500).nullable().optional(),
              ...stamp,
              dataSource: code.nullable().optional(),
            }),
          )
          .max(20),
        // Increment 170 (CJAMS Add Asset, FD 11 img5): asset type and verification are required.
        assets: z
          .array(
            z.object({
              type: code,
              verification: code,
              startOn: day.nullable().optional(),
              endOn: day.nullable().optional(),
              marketValueCents: cents,
              faceValueCents: cents.nullable().optional(),
              amountOwedCents: cents.nullable().optional(),
              disregard: code.nullable().optional(),
              locationName: z.string().trim().max(200).nullable().optional(),
              note: z.string().trim().max(500).nullable().optional(),
              // Increment 183 (FD 11 img5): account, beneficiary and the asset's address.
              accountNumber: text(40),
              beneficiary: text(200),
              address1: text(200),
              address2: text(200),
              city: text(100),
              state: z
                .string()
                .regex(/^[A-Z]{2}$/)
                .nullable()
                .optional(),
              county: text(100),
              zip: z
                .string()
                .regex(/^\d{5}(-\d{4})?$/)
                .nullable()
                .optional(),
              ...stamp,
            }),
          )
          .max(20)
          .optional(),
        personId: z.string().uuid().nullable().optional(),
        deemed: z.boolean().optional(),
        dependentCare: z
          .array(z.object({ childAge: z.number().int().min(0).max(21), monthlyCostCents: cents }))
          .max(10)
          .optional(),
        dependentsOutsideUnit: z.number().int().min(0).max(20).optional(),
        paidOutCents: cents.optional(),
      }),
    )
    .max(30),
});

/** The removal home's household on a IV-E determination (increment 160). */
@Controller('eligibility')
export class IveHouseholdController {
  constructor(
    private readonly ive: IveService,
    private readonly deeming: DeemingCalculator,
    private readonly inherited: IveInherited,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
  ) {}

  /** Saves the household; the deemed income is recalculated and the earlier determination no longer stands. */
  @Put('determinations/:id/household')
  @RequirePermission('eligibility.ive.use', 'use')
  save(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
    @Headers('if-match') ifMatch?: string,
  ) {
    const body = parseBody(HouseholdBody, b);
    const expected = parseIfMatch(ifMatch);
    return this.ive.working(a, id, capabilitiesOf(p.permissions), async (tx, row) => {
      assertVersion(row.version, expected, 'determination');
      const names = await this.users.names(tx, [a.userId]);
      const household = stampHousehold(
        body,
        (row.household as Household | null) ?? null,
        await this.calendar.today(tx),
        names[a.userId] ?? p.displayName,
      );
      await this.deeming.check(tx, household);
      const deemedIncome = await this.deeming.calculate(tx, household);
      const updated = await this.ive.save(tx, row, {
        household,
        deemedIncome,
        outcome: null,
        components: null,
        claimMonths: null,
        determinedAt: null,
      });
      await tx.audit({
        action: 'eligibility.ive-household-saved',
        entityType: IVE_RECORD,
        entityId: id,
        after: {
          members: household.members.length,
          countableIncomeCents: deemedIncome.countableIncomeCents,
          deemedIncomeCents: deemedIncome.deemedIncomeCents,
          ruleRefs: deemedIncome.ruleRefs,
        },
      });
      return { ...updated, deemedIncome };
    });
  }

  /** Calculates without saving, so the specialist sees the trace before saving. */
  @Post('determinations/:id/household/preview')
  @RequirePermission('eligibility.ive.use', 'use')
  preview(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const household = parseBody(HouseholdBody, b);
    return this.ive.working(a, id, capabilitiesOf(p.permissions), async (tx) => {
      await this.deeming.check(tx, household);
      return this.deeming.calculate(tx, household);
    });
  }

  /**
   * Increment 170 (FD 11 Income Summary): a household filled from the service case — the child and
   * the case's members with a role and unit membership from `ive.household-prefill`, and each
   * person's Finance › Income records (earned or not from `ive.income-earned`; the verification is
   * `client-reported` until the specialist verifies it). Not saved: the specialist reviews and saves.
   */
  @Get('determinations/:id/household/prefill')
  @RequirePermission('eligibility.ive.use', 'use')
  prefill(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.ive.working(a, id, capabilitiesOf(p.permissions), async (tx, row) => {
      const inh = await this.inherited.gather(tx, row);
      const decide = async (table: string, facts: Record<string, string>) =>
        (await this.defs.decide(tx, table, facts)).outputs[0] ?? {};
      const people = [
        { personId: inh.child.id, name: inh.child.name, relationship: 'self' },
        ...inh.household.map((h) => ({
          personId: h.personId,
          name: h.name,
          relationship: h.relationship ?? 'other',
        })),
      ];
      const members = [];
      for (const [i, person] of people.entries()) {
        const role =
          i === 0
            ? { role: 'child', inUnit: true }
            : await decide('ive.household-prefill', { relationship: person.relationship });
        const facts = inh.personFacts.find((f) => f.id === person.personId);
        const incomes = [];
        for (const x of facts?.incomes ?? [])
          incomes.push({
            source: x.source,
            earned: (await decide('ive.income-earned', { source: x.source }))['earned'] === true,
            frequency: x.frequency,
            amountCents: x.amountCents,
            startOn: x.fromOn,
            endOn: x.toOn,
            verification: 'client-reported',
            dataSource: 'person-finance',
          });
        members.push({
          key: `p${i + 1}`,
          label: person.name,
          personId: person.personId,
          role: String(role['role'] ?? 'other'),
          inUnit: role['inUnit'] === true,
          incomes,
          assets: [],
        });
      }
      return { month: inh.removedOn.slice(0, 7), members };
    });
  }
}
