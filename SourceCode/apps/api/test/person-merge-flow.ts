import type request from 'supertest';
import { screenedInNeglectReport } from './removal-flow.js';

type Api = () => ReturnType<typeof request>;
type As = (user: string) => Promise<Record<string, string>>;
type Sql = <R extends Record<string, unknown>>(q: string, p?: unknown[]) => Promise<R[]>;

export interface Duplicates {
  readonly survivor: string;
  readonly merged: string;
  readonly other: string;
  readonly parent: string;
  readonly report: string;
  readonly secondReport: string;
  readonly investigation: string;
  readonly case: string;
  /** The merged person's rows copied from the survivor's (so the survivor already has them). */
  readonly copies: Record<string, string>;
}

/**
 * Copies a row with some columns changed (a new id), as ccwis_app in the tenant, so every NOT NULL
 * column keeps a valid value. Returns the new id.
 */
async function copyRow(sql: Sql, table: string, id: string, changes: Record<string, unknown>) {
  const [row] = await sql<{ id: string }>(
    `INSERT INTO ${table}
       SELECT (jsonb_populate_record(NULL::${table}, to_jsonb(r) || $2::jsonb || jsonb_build_object('id', gen_random_uuid()))).*
       FROM ${table} r WHERE r.id = $1 RETURNING id`,
    [id, JSON.stringify(changes)],
  );
  return row!.id;
}

/**
 * Increment 158: a child on an intake report, its CPS case and the service case, with a removal, a
 * purchase authorization, an ICWA inquiry, an identifier and relationships; and a duplicate of the
 * child, typed again, who is on the same report, case and service case, on a second report of its
 * own, and has its own finance, ICWA and profile rows. Synthetic data only.
 */
export async function duplicatesAcrossModules(
  api: Api,
  as: As,
  sql: Sql,
  ids: { caseworker: string; supervisor: string },
  approve: (kind: string) => Promise<void>,
): Promise<Duplicates> {
  const opened = await screenedInNeglectReport(api, as, ids.caseworker, 'Mergefield');
  const inv = `/api/v1/investigation/cases/${opened.investigationId}`;
  await api()
    .post(`${inv}/transitions/accept`)
    .set(await as('caseworker'))
    .expect(201);
  await api()
    .post(`${inv}/requests`)
    .set(await as('caseworker'))
    .send({ kind: 'service-connection', note: 'SYN: services needed' })
    .expect(201);
  await approve('investigation.case-request');
  const caseId = (
    await api()
      .get(inv)
      .set(await as('caseworker'))
      .expect(200)
  ).body.connectedServiceCase.id as string;
  await api()
    .post(`/api/v1/casework/cases/${caseId}/transitions/assign`)
    .set(await as('supervisor'))
    .send({ workerId: ids.caseworker })
    .expect(201);
  await api()
    .post(`/api/v1/casework/cases/${caseId}/removals`)
    .set(await as('caseworker'))
    .send({
      childPersonId: opened.child,
      removedAt: new Date(Date.now() - 2 * 86_400_000).toISOString(),
      manner: 'court-ordered',
      reasons: ['neglect'],
      caretakerStructure: 'single-female',
      legalCustody: 'agency',
      circumstances: 'SYN: removed after the child was found alone.',
      noUnsafeReason: 'SYN: emergency removal before the safety assessment.',
    })
    .expect(201);
  const person = async (givenName: string, familyName: string, birthDate: string, reason?: string) =>
    (
      await api()
        .post('/api/v1/persons')
        .set(await as('intakeWorker'))
        .send({ givenName, familyName, birthDate, ...(reason ? { duplicateReason: reason } : {}) })
        .expect(201)
    ).body.id as string;
  const merged = await person('Rowan', 'Mergefield', '2019-03-03', 'SYN: typed again at a second call');
  const other = await person('Quinn', 'Otherfield', '2016-06-06');
  const secondReport = (
    await api()
      .post('/api/v1/intake/reports')
      .set(await as('intakeWorker'))
      .send({ channel: 'phone' })
      .expect(201)
  ).body.id as string;
  await api()
    .post(`/api/v1/intake/reports/${secondReport}/participants`)
    .set(await as('intakeWorker'))
    .send({ personRole: 'in-household', personId: merged, roles: ['alleged-victim'] })
    .expect(201);

  const one = async (q: string, p: unknown[]) => (await sql<{ id: string }>(q, p))[0]!.id;
  const report = (
    await sql<{ report_id: string }>('SELECT report_id FROM investigation.investigation WHERE id = $1', [
      opened.investigationId,
    ])
  )[0]!.report_id;
  const copies: Record<string, string> = {};
  const rp = await one('SELECT id FROM intake.report_participant WHERE report_id = $1 AND person_id = $2', [
    report,
    opened.child,
  ]);
  copies['participant'] = await copyRow(sql, 'intake.report_participant', rp, {
    person_id: merged,
    roles: ['alleged-victim', 'household-member'],
  });
  const allegation = await one('SELECT id FROM intake.allegation WHERE report_id = $1', [report]);
  copies['allegation'] = await copyRow(sql, 'intake.allegation', allegation, {
    victim_participant_id: copies['participant'],
  });
  const contact = (participantIds: string[]) =>
    one(
      `INSERT INTO intake.intake_contact (id, agency_id, report_id, occurred_at, type, method, contact_name,
         summary, participant_ids, created_by, updated_by)
       SELECT gen_random_uuid(), agency_id, $1, now(), 'collateral', 'phone', 'SYN Contact', 'SYN summary', $2::uuid[], $3, $3
         FROM intake.report WHERE id = $1 RETURNING id`,
      [report, participantIds, ids.caseworker],
    );
  copies['contactBoth'] = await contact([rp, copies['participant']]);
  copies['contactMerged'] = await contact([copies['participant']]);
  const ip = await one(
    'SELECT id FROM investigation.participant WHERE investigation_id = $1 AND person_id = $2',
    [opened.investigationId, opened.child],
  );
  copies['invParticipant'] = await copyRow(sql, 'investigation.participant', ip, { person_id: merged });
  const cm = await one('SELECT id FROM casework.case_member WHERE case_id = $1 AND person_id = $2', [
    caseId,
    opened.child,
  ]);
  copies['member'] = await copyRow(sql, 'casework.case_member', cm, {
    person_id: merged,
    roles: ['child', 'sibling-in-home'],
  });
  const re = await one('SELECT id FROM casework.removal_episode WHERE case_id = $1', [caseId]);
  copies['removal'] = await copyRow(sql, 'casework.removal_episode', re, { child_person_id: merged });
  copies['purchase'] = await one(
    `INSERT INTO finance.purchase_authorization (id, agency_id, case_id, child_person_id, vendor, service,
       amount_cents, status, workflow_version, levels, created_by, updated_by)
     SELECT gen_random_uuid(), agency_id, id, $2, 'SYN Vendor', 'SYN tutoring', 12500, 'submitted', 1,
       '{supervisor}', $3, $3 FROM casework.service_case WHERE id = $1 RETURNING id`,
    [caseId, merged, ids.caseworker],
  );
  copies['inquiry'] = await one(
    `INSERT INTO icwa.inquiry (id, agency_id, child_person_id, case_id, asked_on, respondent, response,
       created_by, updated_by)
     SELECT gen_random_uuid(), agency_id, $2, id, current_date, 'parent', 'no-reason-to-know', $3, $3
       FROM casework.service_case WHERE id = $1 RETURNING id`,
    [caseId, merged, ids.caseworker],
  );
  copies['identifier'] = await one(
    `INSERT INTO person.person_identifier (id, agency_id, person_id, type, value, created_by, updated_by)
     SELECT gen_random_uuid(), agency_id, id, 'medicaid', 'SYN-MA-158', $2, $2 FROM person.person
      WHERE id = $1 RETURNING id`,
    [merged, ids.caseworker],
  );
  const rel = (a: string, b: string, type: string) =>
    one(
      `INSERT INTO person.relationship (id, agency_id, person_a_id, person_b_id, type, created_by, updated_by)
       SELECT gen_random_uuid(), agency_id, $1, $2, $3, $4, $4 FROM person.person WHERE id = $1 RETURNING id`,
      [a, b, type, ids.caseworker],
    );
  copies['relSurvivorParent'] = await rel(opened.parent, opened.child, 'parent');
  copies['relMergedParent'] = await rel(opened.parent, merged, 'parent');
  copies['relBetween'] = await rel(merged, opened.child, 'sibling');
  copies['relOther'] = await rel(merged, other, 'sibling');
  return {
    survivor: opened.child,
    merged,
    other,
    parent: opened.parent,
    report,
    secondReport,
    investigation: opened.investigationId,
    case: caseId,
    copies,
  };
}

/** The rows a merge changes, in a comparable form (to check an unmerge restores them exactly). */
export async function mergeState(sql: Sql, d: Duplicates) {
  const ids = Object.values(d.copies);
  const q = (table: string, cols: string, where: string, p: unknown[]) =>
    sql(`SELECT ${cols} FROM ${table} WHERE ${where} ORDER BY id`, p);
  return {
    participants: await q(
      'intake.report_participant',
      'id, person_id, roles, deleted_at',
      'report_id = ANY($1::uuid[])',
      [[d.report, d.secondReport]],
    ),
    allegations: await q('intake.allegation', 'id, victim_participant_id', 'report_id = $1', [d.report]),
    contacts: await q('intake.intake_contact', 'id, participant_ids', 'report_id = $1', [d.report]),
    invParticipants: await q(
      'investigation.participant',
      'id, person_id, roles, deleted_at',
      'investigation_id = $1',
      [d.investigation],
    ),
    members: await q('casework.case_member', 'id, person_id, roles, deleted_at', 'case_id = $1', [d.case]),
    removals: await q('casework.removal_episode', 'id, child_person_id, episode_no', 'case_id = $1', [
      d.case,
    ]),
    purchases: await q('finance.purchase_authorization', 'id, child_person_id', 'case_id = $1', [d.case]),
    inquiries: await q('icwa.inquiry', 'id, child_person_id', 'id = ANY($1::uuid[])', [ids]),
    identifiers: await q('person.person_identifier', 'id, person_id', 'id = ANY($1::uuid[])', [ids]),
    relationships: await q(
      'person.relationship',
      'id, person_a_id, person_b_id, deleted_at',
      'id = ANY($1::uuid[])',
      [ids],
    ),
    persons: await q('person.person', 'id, merged_into_id', 'id = ANY($1::uuid[])', [[d.survivor, d.merged]]),
  };
}
