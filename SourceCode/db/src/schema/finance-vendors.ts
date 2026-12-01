import { sql } from 'drizzle-orm';
import { boolean, integer, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { standardColumns } from './columns.js';
import { financeSchema } from './finance.js';
import { agency } from './platform.js';
import { providerRef } from './provider.js';
import { agencyIdColumn, tenantIsolation } from './tenancy.js';

/**
 * A payment vendor (Minnesota RFP flow `mn-wf-vendor-registration`; FR7.89, FR7.92, FR8.21;
 * increment 71; D-4 separate from placement providers but linked, D-5 held in the product and synced
 * to the state financial system later, D-6 tax ids encrypted and masked). A vendor is paid only when
 * active, which needs its statewide vendor number.
 */
export const vendor = financeSchema
  .table(
    'vendor',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      legalName: text('legal_name').notNull(),
      /** Lower case, punctuation and company suffixes removed: the duplicate check (FR7.89). */
      normalizedName: text('normalized_name').notNull(),
      /** AES-256-GCM of the tax id (iv:tag:ciphertext, base64); never returned in full without a reveal. */
      tinEncrypted: text('tin_encrypted').notNull(),
      /** HMAC of the tax id, to find duplicates without decrypting. */
      tinHash: text('tin_hash').notNull(),
      tinLast4: text('tin_last4').notNull(),
      /** Code value (vendor-tin-type): ein, ssn. */
      tinType: text('tin_type').notNull(),
      address: text('address').notNull(),
      remittance: text('remittance'),
      /** The statewide vendor number from the state financial system (SWIFT). */
      vendorNumber: text('vendor_number'),
      /** A placement provider that is also this vendor (D-4: separate but linked). */
      providerRefId: uuid('provider_ref_id').references(() => providerRef.id),
      /** draft | pending-number | active | inactive */
      status: text('status').notNull(),
      workflowVersion: integer('workflow_version').notNull(),
      inactiveReason: text('inactive_reason'),
      /**
       * Increment 186 (FD 14 images 8 and 11; M2 finance-payee-setup): the payee's 1099 defaults,
       * copied to its purchase payments and ancillary adjustments (each payment may still change them).
       */
      reportable1099: boolean('reportable_1099').notNull().default(false),
      /** Code table `form-1099-type`; `not-applicable` when not reportable. */
      type1099: text('type_1099').notNull().default('not-applicable'),
      /**
       * Increment 187 (FD 14 image 2 Provider Category; FIN-VEN-7): code table `provider-category`
       * (Placement, Vendor (Paid Service), Community (Non-Paid Service)), several allowed.
       */
      categories: text('categories')
        .array()
        .notNull()
        .default(sql`ARRAY[]::text[]`),
    },
    (t) => [
      uniqueIndex('vendor_tin_uq').on(t.agencyId, t.tinHash),
      uniqueIndex('vendor_number_uq').on(t.agencyId, t.vendorNumber),
      tenantIsolation('vendor'),
    ],
  )
  .enableRLS();
