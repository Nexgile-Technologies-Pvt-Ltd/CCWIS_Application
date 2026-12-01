import { boolean, date, integer, jsonb, pgSchema, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { softDelete, standardColumns } from './columns.js';
import { agency } from './platform.js';
import { agencyIdColumn, tenantIsolation } from './tenancy.js';

/**
 * Module `provider` (data model §2.12): a read model of providers. The provider product is
 * separate (decision 2026-10-06); until its adapter exists, providers are seeded locally (Q8-1).
 */
export const providerSchema = pgSchema('provider');

export const providerRef = providerSchema
  .table(
    'provider_ref',
    {
      ...standardColumns,
      ...softDelete,
      agencyId: agencyIdColumn().references(() => agency.id),
      /** The provider product's id (or a seeded synthetic id). */
      externalId: text('external_id').notNull(),
      name: text('name').notNull(),
      /** Code value (provider-type): kin home, foster home, group home, residential, independent living. */
      type: text('type').notNull(),
      /** Code value (licence-status). */
      licenceStatus: text('licence_status').notNull(),
      capacity: integer('capacity').notNull().default(0),
      county: text('county'),
      /** Increment 183 (FD 11 img37 Provider Address): the provider's address as one line, from the provider product. */
      address: text('address'),
      /** Code value (household-marital-status) of a family home (AFCARS (e)(7); Q38-1, increment 56). */
      householdMaritalStatus: text('household_marital_status'),
      /**
       * Increment 189 (OOH-28; MAP r236-251): what the CJAMS Search Provider filters on, from the
       * provider product: sector (public | private), child characteristics, bundled placement services,
       * zip code, youngest and oldest age accepted, genders accepted.
       */
      searchAttributes: jsonb('search_attributes').$type<Record<string, unknown>>().notNull().default({}),
      /**
       * Increment 250 (OOH-28, 29; spec part B, B6): the Search Provider results and the read-only
       * PLACEMENT DETAILS of the Add Provider form, from the provider product: phone number,
       * provider organization name, primary worker / licensing coordinator (a name from the
       * provider product, not a user of this product), program name, preferred flag and provider
       * category (code value placement-provider-category).
       */
      phone: text('phone'),
      organizationName: text('organization_name'),
      primaryWorker: text('primary_worker'),
      programName: text('program_name'),
      preferred: boolean('preferred').notNull().default(false),
      category: text('category'),
      /**
       * Increment 250 (B6 kinship messages): the children (person ids of this product) the provider
       * resource worker approved for a kinship home. Null = the provider product has not sent the
       * list (not checked); empty = none assigned ("No child records found…").
       */
      kinshipChildPersonIds: uuid('kinship_child_person_ids').array(),
    },
    (t) => [
      uniqueIndex('provider_ref_external_uq').on(t.agencyId, t.externalId),
      tenantIsolation('provider_ref'),
    ],
  )
  .enableRLS();

/**
 * A person in a provider's household (Q38-1; increment 56): the first and second caregivers of a
 * family home, as the provider product records them, with the facts federal reporting needs (AFCARS
 * (e)(9)–(e)(18) for foster parents, (h)(3)–(h)(12) for adoptive parents and guardians). The
 * provider interface fills this; until then it is seeded with synthetic people. Membership is dated.
 */
export const providerMember = providerSchema
  .table(
    'provider_member',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      providerRefId: uuid('provider_ref_id')
        .notNull()
        .references(() => providerRef.id),
      /** The provider product's id for the person. */
      externalId: text('external_id').notNull(),
      /** 1 = first caregiver, 2 = second caregiver; null for other household members. */
      caregiverPosition: integer('caregiver_position'),
      givenName: text('given_name').notNull(),
      familyName: text('family_name').notNull(),
      birthDate: date('birth_date'),
      /**
       * Increment 269 (GAP1-18): the caregiver's social security number from the provider product;
       * shown masked (last four) and in full only to staff who may reveal identifiers (audited).
       */
      ssn: text('ssn'),
      /** Code values: sex, race (several), ethnicity; tribal membership yes | no | unknown. */
      sex: text('sex'),
      races: text('races').array().notNull().default([]),
      ethnicity: text('ethnicity'),
      tribalMembership: text('tribal_membership'),
      fromOn: date('from_on').notNull(),
      toOn: date('to_on'),
    },
    (t) => [
      uniqueIndex('provider_member_external_uq').on(t.agencyId, t.providerRefId, t.externalId),
      tenantIsolation('provider_member'),
    ],
  )
  .enableRLS();
