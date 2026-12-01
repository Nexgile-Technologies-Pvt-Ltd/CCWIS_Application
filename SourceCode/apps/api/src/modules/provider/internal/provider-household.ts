import { ConcurrencyConflictError, NotFoundError } from '@ccwis/contracts';
import { providerMember, providerRef } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import type { ProviderHousehold } from '../provider.api.js';
import { kinTypes } from './kinship.js';

export interface HouseholdInput {
  readonly maritalStatus: string | null;
  readonly members: readonly {
    externalId: string;
    caregiverPosition: number | null;
    givenName: string;
    familyName: string;
    birthDate: string | null;
    /** Increment 269: optional; an update without it keeps the stored number. */
    ssn?: string | null | undefined;
    sex: string | null;
    races: readonly string[];
    ethnicity: string | null;
    tribalMembership: 'yes' | 'no' | 'unknown' | null;
    fromOn: string;
    toOn: string | null;
  }[];
}

/**
 * A provider's household (Q38-1; increment 56). The provider interface sends it (by the provider
 * product's ids), and federal reporting reads it: the household's marital status and its first and
 * second caregivers over time.
 */
@Injectable()
export class ProviderHouseholds {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
  ) {}

  async households(tx: Tx, providerIds: readonly string[]): Promise<ProviderHousehold[]> {
    const ids = [...new Set(providerIds)];
    if (ids.length === 0) return [];
    const providers = await tx.db
      .select({
        id: providerRef.id,
        type: providerRef.type,
        maritalStatus: providerRef.householdMaritalStatus,
      })
      .from(providerRef)
      .where(inArray(providerRef.id, ids));
    const members = await tx.db
      .select()
      .from(providerMember)
      .where(inArray(providerMember.providerRefId, ids))
      .orderBy(asc(providerMember.caregiverPosition), asc(providerMember.fromOn));
    const kin = await kinTypes(
      this.defs,
      tx,
      providers.map((p) => p.type),
    );
    return providers.map((p) => ({
      providerId: p.id,
      kin: kin.has(p.type),
      maritalStatus: p.maritalStatus,
      members: members
        .filter((m) => m.providerRefId === p.id)
        .map((m) => ({
          caregiverPosition: m.caregiverPosition,
          // Increment 189 (GAP-14): the guardian names the disclosure checklist fills in.
          givenName: m.givenName,
          familyName: m.familyName,
          birthDate: m.birthDate,
          // Increment 269 (GAP1-18): masked; the full number only through `memberSsn` (audited).
          ssnLast4: m.ssn ? m.ssn.slice(-4) : null,
          sex: m.sex,
          races: m.races,
          ethnicity: m.ethnicity,
          tribalMembership: m.tribalMembership,
          fromOn: m.fromOn,
          toOn: m.toOn,
        })),
    }));
  }

  /**
   * Increment 269 (GAP1-18): the full social security number of a provider's caregiver (position 1
   * or 2, current), for a reveal the caller authorises and audits.
   */
  async memberSsn(tx: Tx, providerId: string, position: number): Promise<string | null> {
    const rows = await tx.db
      .select({ ssn: providerMember.ssn, toOn: providerMember.toOn })
      .from(providerMember)
      .where(
        and(eq(providerMember.providerRefId, providerId), eq(providerMember.caregiverPosition, position)),
      );
    return rows.find((r) => !r.toOn)?.ssn ?? null;
  }

  /** Sets the household from the provider interface: members are matched by their external ids. */
  update(actor: ActorContext, providerId: string, input: HouseholdInput, expected?: number) {
    return this.uow.run(actor, async (tx) => {
      const [provider] = await tx.db
        .select({ id: providerRef.id, version: providerRef.version })
        .from(providerRef)
        .where(eq(providerRef.id, providerId));
      if (!provider) throw new NotFoundError('Provider not found');
      assertVersion(provider.version, expected, 'provider'); // Increment 132 (F4 phase 1)
      await assertCodes(tx, this.codes, [
        { field: 'maritalStatus', table: 'household-marital-status', value: input.maritalStatus },
        ...input.members.flatMap((m, i) => [
          { field: `members.${i}.sex`, table: 'sex', value: m.sex },
          { field: `members.${i}.races`, table: 'race', value: [...m.races] },
          { field: `members.${i}.ethnicity`, table: 'ethnicity', value: m.ethnicity },
        ]),
      ]);
      const saved = await tx.db
        .update(providerRef)
        .set({
          householdMaritalStatus: input.maritalStatus,
          version: provider.version + 1,
          updatedBy: actor.userId,
          updatedAt: tx.now,
        })
        .where(and(eq(providerRef.id, providerId), eq(providerRef.version, provider.version)))
        .returning({ id: providerRef.id });
      if (!saved.length) throw new ConcurrencyConflictError('The provider changed meanwhile. Send it again.');
      for (const m of input.members) {
        const values = {
          caregiverPosition: m.caregiverPosition,
          givenName: m.givenName.trim(),
          familyName: m.familyName.trim(),
          birthDate: m.birthDate,
          ...(m.ssn !== undefined ? { ssn: m.ssn } : {}),
          sex: m.sex,
          races: [...m.races],
          ethnicity: m.ethnicity,
          tribalMembership: m.tribalMembership,
          fromOn: m.fromOn,
          toOn: m.toOn,
          updatedBy: actor.userId,
          updatedAt: tx.now,
        };
        const [existing] = await tx.db
          .select({ id: providerMember.id })
          .from(providerMember)
          .where(
            and(eq(providerMember.providerRefId, providerId), eq(providerMember.externalId, m.externalId)),
          );
        if (existing)
          await tx.db.update(providerMember).set(values).where(eq(providerMember.id, existing.id));
        else
          await tx.db.insert(providerMember).values({
            ...values,
            agencyId: actor.agencyId,
            providerRefId: providerId,
            externalId: m.externalId,
            createdBy: actor.userId,
          });
      }
      await tx.audit({
        action: 'provider.household-updated',
        entityType: 'provider.provider',
        entityId: providerId,
        after: { maritalStatus: input.maritalStatus, members: input.members.map((m) => m.externalId) },
      });
      return (await this.households(tx, [providerId]))[0];
    });
  }
}
