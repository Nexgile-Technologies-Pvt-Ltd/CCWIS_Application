import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../src/ids.js';

/**
 * Tenant isolation for providers, removal episodes and placements (ADR-007, DM1): visible only to
 * their agency, never written into another agency, never hard-deleted. One transaction, rolled
 * back. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
const SYSTEM_USER = '00000000-0000-7000-8000-000000000000';

if (!url && process.env['CI']) {
  throw new Error('DATABASE_URL must be set in CI; integration tests may not be skipped there');
}

describe.skipIf(!url)('row-level security (provider and removal tables)', () => {
  let client: pg.Client;
  const agencyA = uuidv7();
  const agencyB = uuidv7();
  const caseA = uuidv7();
  const childA = uuidv7();
  const episodeA = uuidv7();
  const providerA = uuidv7();
  const placementA = uuidv7();

  const asTenant = (tenant: string) => client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant]);
  const insertProvider = (id: string, agencyId: string, externalId: string) =>
    client.query(
      `INSERT INTO provider.provider_ref (id, agency_id, external_id, name, type, licence_status, capacity, created_by, updated_by)
       VALUES ($1, $2, $3, 'SYN Foster Home', 'foster-home', 'licensed', 2, $4, $4)`,
      [id, agencyId, externalId, SYSTEM_USER],
    );

  beforeAll(async () => {
    client = new pg.Client({ connectionString: url });
    await client.connect();
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE ccwis_app');
    for (const [agency, name] of [
      [agencyA, 'SYN Agency A'],
      [agencyB, 'SYN Agency B'],
    ] as const) {
      await asTenant(agency);
      await client.query(
        `INSERT INTO platform.agency (id, name, type, time_zone, created_by, updated_by)
         VALUES ($1, $2, 'county', 'America/Chicago', $3, $3)`,
        [agency, name, SYSTEM_USER],
      );
    }
    await asTenant(agencyA);
    await client.query(
      `INSERT INTO casework.service_case (id, agency_id, case_number, status, workflow_key, workflow_version,
         program_area, supervisor_id, opened_at, created_by, updated_by)
       VALUES ($1, $2, 'SVC-26-00001', 'open', 'cps.service-case', 1, 'child-protection', $3, now(), $3, $3)`,
      [caseA, agencyA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO person.person (id, agency_id, person_number, given_name, family_name, created_by, updated_by)
       VALUES ($1, $2, 'SYN-P-1', 'SYN Child', 'SYN Family', $3, $3)`,
      [childA, agencyA, SYSTEM_USER],
    );
    await insertProvider(providerA, agencyA, 'SYN-PRV-1');
    await client.query(
      `INSERT INTO casework.removal_episode (id, agency_id, case_id, child_person_id, episode_no, status, workflow_version,
         removed_at, manner, reasons, caretaker_structure, legal_custody, circumstances, created_by, updated_by)
       VALUES ($1, $2, $3, $4, 1, 'draft', 1, now(), 'court-ordered', '{neglect}', 'married-couple', 'agency', 'SYN', $5, $5)`,
      [episodeA, agencyA, caseA, childA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO casework.placement (id, agency_id, case_id, episode_id, provider_ref_id, setting, start_at, status,
         created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, 'foster-family-non-relative', now(), 'submitted', $6, $6)`,
      [placementA, agencyA, caseA, episodeA, providerA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO casework.living_arrangement (id, agency_id, case_id, episode_id, type, start_at, created_by, updated_by)
       VALUES ($1, $2, $3, $4, 'runaway', now(), $5, $5)`,
      [uuidv7(), agencyA, caseA, episodeA, SYSTEM_USER],
    );
    const plan = uuidv7();
    await client.query(
      `INSERT INTO casework.permanency_plan (id, agency_id, case_id, child_person_id, version_no, status, workflow_version,
         primary_goal, goal_set_on, created_by, updated_by)
       VALUES ($1, $2, $3, $4, 1, 'draft', 1, 'reunification', current_date, $5, $5)`,
      [plan, agencyA, caseA, childA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO casework.permanency_review (id, agency_id, case_id, plan_id, reviewed_on, remains_appropriate, progress,
         created_by, updated_by)
       VALUES ($1, $2, $3, $4, current_date, true, 'SYN', $5, $5)`,
      [uuidv7(), agencyA, caseA, plan, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO eligibility.ive_determination (id, agency_id, case_id, removal_episode_id, child_person_id, type, status,
         workflow_version, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, 'foster-care', 'to-be-assigned', 1, $6, $6)`,
      [uuidv7(), agencyA, caseA, episodeA, childA, SYSTEM_USER],
    );
    const validation = uuidv7();
    const run = uuidv7();
    const paymentA = uuidv7();
    await client.query(
      `INSERT INTO finance.placement_validation (id, agency_id, case_id, placement_id, removal_episode_id, child_person_id,
         provider_ref_id, period_month, service_from, service_to, days, status, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, '2026-09-01', '2026-09-01', '2026-09-30', 30, 'validated', $8, $8)`,
      [validation, agencyA, caseA, placementA, episodeA, childA, providerA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO finance.payment_run (id, agency_id, period_month, type, status, workflow_version, created_by, updated_by)
       VALUES ($1, $2, '2026-09-01', 'maintenance', 'draft', 1, $3, $3)`,
      [run, agencyA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO finance.payment (id, agency_id, run_id, validation_id, case_id, child_person_id, provider_ref_id,
         service_from, service_to, days, daily_rate_cents, amount_cents, funding_source, rate_ref, status, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, '2026-09-01', '2026-09-30', 30, 2500, 75000, 'state', 'finance.board-rate@v1', 'draft', $8, $8)`,
      [paymentA, agencyA, run, validation, caseA, childA, providerA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO finance.maintenance_adjustment (id, agency_id, payment_id, case_id, child_person_id, provider_ref_id,
         service_from, service_to, funding_source, amount_cents, reason, note, status, workflow_version, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, '2026-09-01', '2026-09-30', 'state', -2500, 'overpaid', 'SYN: one day overpaid', 'submitted', 1, $7, $7)`,
      [uuidv7(), agencyA, paymentA, caseA, childA, providerA, SYSTEM_USER],
    );
    const receivableA = uuidv7();
    await client.query(
      `INSERT INTO finance.receivable (id, agency_id, provider_ref_id, case_id, source, reason, note, original_cents, balance_cents, status, workflow_version, created_by, updated_by)
       VALUES ($1, $2, $3, $4, 'manual', 'overpayment', 'SYN: overpaid in September', 5000, 5000, 'submitted', 1, $5, $5)`,
      [receivableA, agencyA, providerA, caseA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO finance.receivable_transaction (id, agency_id, receivable_id, kind, amount_cents, received_on, method, status, created_by, updated_by)
       VALUES ($1, $2, $3, 'receipt', 1000, '2026-10-01', 'check', 'posted', $4, $4)`,
      [uuidv7(), agencyA, receivableA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO casework.safe_care_plan (id, agency_id, case_id, child_person_id, version_no, status, workflow_version,
         created_by, updated_by)
       VALUES ($1, $2, $3, $4, 1, 'draft', 1, $5, $5)`,
      [uuidv7(), agencyA, caseA, childA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO casework.case_contact (id, agency_id, case_id, type, purpose, occurred_at, participant_person_ids,
         narrative, editable_until, created_by, updated_by)
       VALUES ($1, $2, $3, 'face-to-face', 'case-management', now(), ARRAY[$4]::uuid[], 'SYN contact', now(), $5, $5)`,
      [uuidv7(), agencyA, caseA, childA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO casework.adoption (id, agency_id, case_id, child_person_id, status, workflow_version, created_by, updated_by)
       VALUES ($1, $2, $3, $4, 'planning', 1, $5, $5)`,
      [uuidv7(), agencyA, caseA, childA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO icwa.jurisdiction_transfer (id, agency_id, case_id, child_person_id, tribe, requested_by, requested_on, status, created_by, updated_by)
       VALUES ($1, $2, $3, $4, 'syn-tribe-a', 'tribe', current_date, 'requested', $5, $5)`,
      [uuidv7(), agencyA, caseA, childA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO icwa.tribal_disclosure (id, agency_id, case_id, child_person_id, tribe, kind, contents, requested_on, status, workflow_version, created_by, updated_by)
       VALUES ($1, $2, $3, $4, 'syn-tribe-a', 'case-file', ARRAY['case-plan'], current_date, 'requested', 1, $5, $5)`,
      [uuidv7(), agencyA, caseA, childA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO icwa.early_notice (id, agency_id, case_id, child_person_id, tribe, event, event_at, due_at, status, created_by, updated_by)
       VALUES ($1, $2, $3, $4, 'syn-tribe-a', 'services', now(), now() + interval '7 days', 'due', $5, $5)`,
      [uuidv7(), agencyA, caseA, childA, SYSTEM_USER],
    );
    const planA = uuidv7();
    await client.query(
      `INSERT INTO casework.placement_plan (id, agency_id, case_id, episode_id, child_person_id, version_no, status, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, 1, 'draft', $6, $6)`,
      [planA, agencyA, caseA, episodeA, childA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO casework.placement_plan_signature (id, agency_id, plan_id, role, name, created_by, updated_by)
       VALUES ($1, $2, $3, 'agency', 'SYN Worker', $4, $4)`,
      [uuidv7(), agencyA, planA, SYSTEM_USER],
    );
    const paA = uuidv7();
    await client.query(
      `INSERT INTO finance.purchase_authorization (id, agency_id, case_id, vendor, service, amount_cents, status, workflow_version, levels, created_by, updated_by)
       VALUES ($1, $2, $3, 'SYN Vendor', 'SYN bus pass', 4500, 'approved', 1, ARRAY['supervisor'], $4, $4)`,
      [paA, agencyA, caseA, SYSTEM_USER],
    );
    const ancillaryA = uuidv7();
    await client.query(
      `INSERT INTO finance.ancillary_payment (id, agency_id, case_id, placement_id, child_person_id, provider_ref_id, payment_type, from_on, to_on, amount_cents, status, workflow_version, levels, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, 'clothing', '2026-09-01', '2026-09-30', 15000, 'submitted', 1, ARRAY['supervisor'], $7, $7)`,
      [ancillaryA, agencyA, caseA, placementA, childA, providerA, SYSTEM_USER],
    );
    const cycleA = uuidv7();
    await client.query(
      `INSERT INTO reporting.qa_cycle (id, agency_id, name, criteria, sample_size, status, workflow_version, created_by, updated_by)
       VALUES ($1, $2, 'SYN cycle', '{"caseTypes":[],"status":"open"}', 5, 'configured', 1, $3, $3)`,
      [cycleA, agencyA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO reporting.qa_review (id, agency_id, cycle_id, case_id, case_number, status, created_by, updated_by)
       VALUES ($1, $2, $3, $4, 'SVC-26-00001', 'pending', $5, $5)`,
      [uuidv7(), agencyA, cycleA, caseA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO provider.provider_member (id, agency_id, provider_ref_id, external_id, caregiver_position, given_name, family_name, from_on, created_by, updated_by)
       VALUES ($1, $2, $3, 'SYN-PM-1', 1, 'SYN Alder', 'SYN Fieldstone', '2020-01-01', $4, $4)`,
      [uuidv7(), agencyA, providerA, SYSTEM_USER],
    );
    const categoryA = uuidv7();
    const documentA = uuidv7();
    const envelopeA = uuidv7();
    await client.query(
      `INSERT INTO documents.document_category (id, agency_id, key, label, retention_class, created_by, updated_by)
       VALUES ($1, $2, 'signed-agreements', 'Signed agreements', 'case', $3, $3)`,
      [categoryA, agencyA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO documents.document (id, agency_id, category_id, subject_type, subject_id, title, content_type, object_key, sha256, source, created_by, updated_by)
       VALUES ($1, $2, $3, 'casework.service-case', $4, 'SYN placement agreement', 'application/pdf', $6, 'syn-hash', 'uploaded', $5, $5)`,
      [documentA, agencyA, categoryA, caseA, SYSTEM_USER, `${agencyA}/syn-document`],
    );
    await client.query(
      `INSERT INTO esign.signature_envelope (id, agency_id, case_id, child_person_id, document_id, document_sha256, title, status, workflow_version, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, 'syn-hash', 'SYN placement agreement', 'draft', 1, $6, $6)`,
      [envelopeA, agencyA, caseA, childA, documentA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO esign.signature (id, agency_id, envelope_id, position, role, name, delivery, status, created_by, updated_by)
       VALUES ($1, $2, $3, 1, 'parent', 'SYN Parent', 'in-person', 'pending', $4, $4)`,
      [uuidv7(), agencyA, envelopeA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO finance.vendor (id, agency_id, legal_name, normalized_name, tin_encrypted, tin_hash, tin_last4, tin_type, address, status, workflow_version, created_by, updated_by)
       VALUES ($1, $2, 'SYN Learning Center LLC', 'syn learning center', 'syn-cipher', 'syn-hash', '0001', 'ein', 'SYN 1 Main St', 'draft', 1, $3, $3)`,
      [uuidv7(), agencyA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO workflow.job_run (id, agency_id, job_key, period, status, created_by, updated_by)
       VALUES ($1, $2, 'casework.credit-check-eligibility', '2026-10', 'done', $3, $3)`,
      [uuidv7(), agencyA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO casework.case_access_grant (id, agency_id, case_id, purpose, reference_id, capability, created_by, updated_by)
       VALUES ($1, $2, $3, 'qa-review', $1, 'casework.case.qa-read', $4, $4)`,
      [uuidv7(), agencyA, caseA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO casework.credit_check (id, agency_id, case_id, person_id, removal_id, status, workflow_version, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, 'blocked', 1, $6, $6)`,
      [uuidv7(), agencyA, caseA, childA, episodeA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO icpc.icpc_incoming (id, agency_id, batch_id, request_number, sending_state, received_on, child_given_name, child_family_name, placement_type, resource_name, status, workflow_version, created_by, updated_by)
       VALUES ($1, $2, $1, 'ICPC-26-00002', 'WI', '2026-10-01', 'SYN Ash', 'SYN Fieldstone', 'relative', 'SYN Uncle Basil', 'received', 1, $3, $3)`,
      [uuidv7(), agencyA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO icpc.icpc_request (id, agency_id, case_id, child_person_id, batch_id, request_number, receiving_state, placement_type, status, workflow_version, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $1, 'ICPC-26-00001', 'WI', 'relative', 'draft', 1, $5, $5)`,
      [uuidv7(), agencyA, caseA, childA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO finance.ancillary_adjustment (id, agency_id, ancillary_payment_id, case_id, provider_ref_id, amount_cents, reason, note, status, workflow_version, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, -5000, 'overpaid', 'SYN: refund of an overpayment', 'submitted', 1, $6, $6)`,
      [uuidv7(), agencyA, ancillaryA, caseA, providerA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO finance.pa_payment (id, agency_id, purchase_authorization_id, case_id, vendor, invoice_number, invoice_on, service_on, amount_cents, status, workflow_version, created_by, updated_by)
       VALUES ($1, $2, $3, $4, 'SYN Vendor', 'SYN-INV-1', '2026-10-01', '2026-09-30', 4500, 'submitted', 1, $5, $5)`,
      [uuidv7(), agencyA, paA, caseA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO casework.guardianship (id, agency_id, case_id, child_person_id, status, workflow_version, created_by, updated_by)
       VALUES ($1, $2, $3, $4, 'planning', 1, $5, $5)`,
      [uuidv7(), agencyA, caseA, childA, SYSTEM_USER],
    );
    const runA = uuidv7();
    await client.query(
      `INSERT INTO reporting.afcars_run (id, agency_id, period_start, period_end, status, workflow_version, element_summary, meets_standard, rules_ref, created_by, updated_by)
       VALUES ($1, $2, '2026-04-01', '2026-09-30', 'generated', 1, '[]', true, 'SYN', $3, $3)`,
      [runA, agencyA, SYSTEM_USER],
    );
    await client.query(
      `INSERT INTO reporting.afcars_record (id, agency_id, run_id, child_person_id, case_id, record_number, elements, errors, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, 'SYN-R1', '{}', '[]', $6, $6)`,
      [uuidv7(), agencyA, runA, childA, caseA, SYSTEM_USER],
    );
  });

  afterAll(async () => {
    await client?.query('ROLLBACK');
    await client?.end();
  });

  it('shows providers, episodes and placements only to their agency', async () => {
    await asTenant(agencyB);
    for (const table of [
      'provider.provider_ref',
      'casework.removal_episode',
      'casework.placement',
      'casework.living_arrangement',
      'casework.permanency_plan',
      'casework.permanency_review',
      'eligibility.ive_determination',
      'finance.placement_validation',
      'finance.payment_run',
      'finance.payment',
      'casework.safe_care_plan',
      'casework.case_contact',
      'casework.adoption',
      'icwa.jurisdiction_transfer',
      'icwa.tribal_disclosure',
      'icwa.early_notice',
      'casework.placement_plan',
      'casework.placement_plan_signature',
      'reporting.afcars_run',
      'reporting.afcars_record',
      'casework.guardianship',
      'finance.purchase_authorization',
      'finance.pa_payment',
      'finance.ancillary_payment',
      'finance.ancillary_adjustment',
      'finance.maintenance_adjustment',
      'finance.receivable',
      'finance.receivable_transaction',
      'icpc.icpc_request',
      'icpc.icpc_incoming',
      'casework.credit_check',
      'casework.case_access_grant',
      'workflow.job_run',
      'finance.vendor',
      'esign.signature_envelope',
      'esign.signature',
      'provider.provider_member',
      'reporting.qa_cycle',
      'reporting.qa_review',
    ]) {
      expect((await client.query(`SELECT id FROM ${table}`)).rowCount).toBe(0);
    }
    await asTenant(agencyA);
    expect((await client.query('SELECT id FROM casework.removal_episode')).rows.map((r) => r.id)).toEqual([
      episodeA,
    ]);
  });

  it('refuses a provider written into another agency', async () => {
    await asTenant(agencyA);
    await client.query('SAVEPOINT cross_tenant');
    await expect(insertProvider(uuidv7(), agencyB, 'SYN-PRV-2')).rejects.toThrow(/row-level security/);
    await client.query('ROLLBACK TO SAVEPOINT cross_tenant');
  });

  it('does not allow hard deletes of placements (DM8 soft delete)', async () => {
    await asTenant(agencyA);
    await client.query('SAVEPOINT hard_delete');
    await expect(client.query('DELETE FROM casework.placement')).rejects.toThrow(/permission denied/);
    await client.query('ROLLBACK TO SAVEPOINT hard_delete');
  });
});
