// The starting records of the guardianship and adoption live walks (increments 286 and 287), built
// through the running local API as the synthetic users: what the videos show as preconditions, months
// before the walk starts (a removal and a placement that the UI walk cannot date that far back without
// waiting). Everything the videos show happening is then done in the browser by the walk itself.
// Synthetic data only; every name carries "SYN" and the run's letters (SCN_SUFFIX), so a walk can run
// again and again on the same database. Each run gets its own synthetic homes, so the capacity of the
// seeded homes never fills up.
import {
  AGENCY,
  ago,
  approve,
  citizenChild,
  dateAgo,
  get,
  noon,
  noteFields,
  person,
  post,
  screenedIn,
  tenant,
  userId,
} from './dev-stack.mjs';
import { unsafeSafetyAssessment } from './ive-chain.mjs';

const SUFFIX = process.env.SCN_SUFFIX || '';

/**
 * A synthetic family home of the run with two caregivers (provider members with a synthetic SSN),
 * in Demo County: written as tools/seed-dev.mjs writes the seeded homes (the provider product's
 * adapter is not part of the local stack).
 */
async function home(kind, type, [first, second] = ['SYN Guardian One', 'SYN Guardian Two']) {
  const system = await userId('syn.admin1');
  const externalId = `SYN-PRV-${kind.replace(/\s/g, '').slice(0, 6).toUpperCase()}-${SUFFIX.toUpperCase()}`;
  const name = `SYN ${kind} Home ${SUFFIX}`;
  const [row] = await tenant(
    `INSERT INTO provider.provider_ref (id, agency_id, external_id, name, type, licence_status, capacity, county,
       address, search_attributes, household_marital_status, created_by, updated_by)
     VALUES (gen_random_uuid(), $1, $2, $3, $4, 'licensed', 2, 'Demo County', $5, $6, 'married-couple', $7, $7)
     RETURNING id`,
    [
      AGENCY,
      externalId,
      name,
      type,
      '12 SYN Provider Way, Synville, MN-55001',
      JSON.stringify({ sector: 'public', zip: '55001', youngestAge: 0, oldestAge: 17 }),
      system,
    ],
  );
  const caregivers = [];
  for (const [position, given, sex, born] of [
    [1, first, 'f', '1979-03-03'],
    [2, second, 'm', '1977-07-07'],
  ]) {
    await tenant(
      `INSERT INTO provider.provider_member (id, agency_id, provider_ref_id, external_id, caregiver_position, given_name,
         family_name, birth_date, sex, races, ethnicity, tribal_membership, from_on, ssn, created_by, updated_by)
       VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, ARRAY['white'], 'not-hispanic', 'no', '2010-01-01',
         $9, $10, $10)`,
      [
        AGENCY,
        row.id,
        `${externalId}-${position}`,
        position,
        given,
        SUFFIX,
        born,
        sex,
        `SYN00${position}${position}${position}`,
        system,
      ],
    );
    caregivers.push(`${given} ${SUFFIX}`);
  }
  return { id: row.id, name, externalId, caregivers };
}

/**
 * A child of the run in an out-of-home service case of syn.caseworker: screened-in report, accepted
 * Unsafe safety assessment, Case Connect, the removal `removedDaysAgo` back with the agency's legal
 * custody ("Committed to the agency"), approved; then the placement with `placeWith` from
 * `placedDaysAgo`, approved.
 */
async function childInCare({ given, birthDate, removedDaysAgo, placedDaysAgo, placeWith, setting }) {
  const child = await citizenChild(given, SUFFIX, birthDate);
  const parent = await person('SYN Parent', SUFFIX, '1988-04-04');
  const { investigationId } = await screenedIn(
    [
      [child, ['alleged-victim']],
      [parent, ['alleged-maltreator']],
    ],
    [[child, parent, 'neglect']],
    'SYN narrative: the child was left alone for two days.',
    { 'gn-supervision': true, 'md-severity': true },
  );
  const inv = `/investigation/cases/${investigationId}`;
  await post('syn.caseworker', `${inv}/transitions/accept`);
  await unsafeSafetyAssessment(investigationId, child);
  await post('syn.caseworker', `${inv}/requests`, {
    kind: 'service-connection',
    note: 'SYN: removal expected',
  });
  await approve(['syn.director', 'syn.supervisor'], 'investigation.case-request', [investigationId]);
  const caseId = (await get('syn.caseworker', inv)).connectedServiceCase.id;
  await post('syn.supervisor', `/casework/cases/${caseId}/transitions/assign`, {
    workerId: await userId('syn.caseworker'),
  });
  const removedOn = dateAgo(removedDaysAgo);
  const removal = (
    await post('syn.caseworker', `/casework/cases/${caseId}/removals`, {
      childPersonId: child,
      removedAt: noon(removedOn),
      manner: 'court-ordered',
      reasons: ['neglect'],
      caretakerStructure: 'single-female',
      legalCustody: 'agency',
      circumstances: 'SYN: removed after the child was found alone.',
      noUnsafeReason: 'SYN: emergency removal before the safety assessment.',
    })
  ).id;
  // The Removal Start Date Checklist needs the agency's legal custody in Court first.
  await post('syn.caseworker', `/court/cases/${caseId}/custody`, {
    childPersonId: child,
    custodian: 'committed-agency',
    fromOn: removedOn,
  });
  await post('syn.caseworker', `/casework/removals/${removal}/transitions/submit`);
  await approve(['syn.director', 'syn.supervisor'], 'casework.removal', [removal, caseId]);
  await post('syn.caseworker', `/casework/removals/${removal}/placements`, {
    providerId: placeWith.id,
    setting,
    startAt: noon(dateAgo(placedDaysAgo)),
    justification: 'SYN: the home keeps the child close to the family and school.',
  });
  await approve(['syn.supervisor', 'syn.director'], 'casework.placement', [caseId, removal, child]);
  const [c] = await tenant(`SELECT case_number FROM casework.service_case WHERE id = $1`, [caseId]);
  return {
    caseId,
    caseNumber: c.case_number,
    child,
    childName: `${given} ${SUFFIX}`,
    birthDate,
    parent,
    parentName: `SYN Parent ${SUFFIX}`,
    removal,
    removedOn,
  };
}

function suffix() {
  if (!/^[A-Za-z]{3,}$/.test(SUFFIX)) throw new Error('The walks need SCN_SUFFIX (letters, one per run)');
  return SUFFIX;
}

/** Increment 286: a child placed with a relative home for 260 days (GAP preconditions: the walk dates the custody and guardianship order 40 days back, after more than six months with the guardians). */
export async function gapWalk() {
  suffix();
  const kin = await home('Kin', 'kin-home');
  // The secondary guardian's own home and provider ID (increment 279: a switch needs both IDs).
  const kinTwo = await home('Kin Two', 'kin-home', ['SYN Guardian Two', 'SYN Kin Two Partner']);
  const foster = await home('Foster', 'foster-home', ['SYN Foster One', 'SYN Foster Two']);
  const c = await childInCare({
    given: 'SYN Gapchild',
    birthDate: '2016-03-14',
    removedDaysAgo: 270,
    placedDaysAgo: 260,
    placeWith: kin,
    setting: 'foster-family-relative',
  });
  return { suffix: SUFFIX, ...c, kin, kinTwo, foster };
}

/** Increment 287: a child placed in a pre-adoptive home for 200 days (adoption preconditions). */
export async function adoptionWalk() {
  suffix();
  const family = await home('Adoptive', 'foster-home', ['SYN Adoptive One', 'SYN Adoptive Two']);
  const c = await childInCare({
    given: 'SYN Adoptchild',
    birthDate: '2019-05-20',
    removedDaysAgo: 210,
    placedDaysAgo: 200,
    placeWith: family,
    setting: 'pre-adoptive-home',
  });
  // The agency's post-placement visits in the pre-adoptive home over those months (the product's
  // finalisation step, decision Q12; the video does not show them).
  for (const days of [150, 100, 40])
    await post('syn.caseworker', `/casework/cases/${c.caseId}/contacts`, {
      type: 'home-visit',
      purpose: 'post-placement-visit',
      participantPersonIds: [c.child],
      inResidence: true,
      ...noteFields(ago(days), [c.child]),
      narrative: 'SYN: the child is settled with the family.',
    });
  return { suffix: SUFFIX, ...c, family };
}
