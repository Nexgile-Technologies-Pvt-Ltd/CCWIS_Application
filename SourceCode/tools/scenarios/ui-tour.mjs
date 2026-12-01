// LOCAL dev stack only (the dev-stack helpers refuse any other host). The UI tour: one record left at
// each stage of the recently changed flows, so every page can be opened with realistic data and
// reviewed. Synthetic data only; every name carries "SYN SCN" and the family name Tour<SCN_SUFFIX>.
//
//   node tools/seed-scenarios-dev.mjs ui-tour            # build the tour (or report the one built)
//   SCN_SUFFIX=B node tools/seed-scenarios-dev.mjs ui-tour   # a second, separate tour family
//   TOUR_STAGES=4 SCN_SUFFIX=B node tools/seed-scenarios-dev.mjs ui-tour   # only stage 4, same family
//
// Stages (each prints the page to open and who to sign in as):
//   1. Intake draft, fully filled: anonymous reporter, four people, relationships, two allegations with
//      their own location and address (CPS-035..038), narrative, history clearance.  syn.intake
//   2. Intake draft with one person, made to try Delete draft (CPS-040).                 syn.intake
//   3. Intake waiting for the supervisor's screening decision.                          syn.supervisor
//   4. CPS investigation, accepted: relationships, three contact notes (one pinned), a SAFE-C draft
//      with Yes/No answers to clear (CW-ASMT-008) and a SAFE-C sent for approval (CW-ASMT-011).
//                                                                     syn.caseworker / syn.supervisor
//   5. In-home service case from Case Connect: a draft service plan with a goal, objective and action
//      (the Service Plan page), and contact notes (CW-ASMT-007).                        syn.caseworker
// Each stage reports a refusal and carries on with the next.
import {
  approve,
  citizenChild,
  dateAgo,
  finishedChild,
  get,
  inv,
  noteFields,
  patch,
  person,
  post,
  put,
  SDM_NO,
  screenedIn,
  SUFFIX,
  tenant,
  userId,
} from './dev-stack.mjs';

const FAMILY = `Tour${SUFFIX}`;
const WEB = 'http://localhost:4200';
const ADDRESS = {
  home: '1400 SYN Elm Street, Jefferson City, MO 65101',
  school: '220 SYN School Road, Jefferson City, MO 65109',
};

async function stage(out, name, work) {
  try {
    out.push({ stage: name, ...(await work()) });
  } catch (err) {
    out.push({ stage: name, failed: String(err.message).slice(0, 500) });
  }
}

/** A report drafted by syn.intake with the people ([personId, roles]); returns the id and view. */
async function draftWith(people) {
  const id = (await post('syn.intake', '/intake/reports', { channel: 'phone' })).id;
  for (const [personId, roles] of people)
    await post('syn.intake', `/intake/reports/${id}/participants`, {
      personRole: 'in-household',
      personId,
      roles,
    });
  return { id, view: await get('syn.intake', `/intake/reports/${id}`) };
}

const part = (view, personId) => view.participants.find((p) => p.personId === personId).id;

/** The full draft: everything the intake pages show, left in Draft for the worker. */
async function fullDraft(kids, mother, father, sibling) {
  const { id, view } = await draftWith([
    [kids, ['alleged-victim']],
    [mother, ['alleged-maltreator', 'parent']],
    [father, ['parent', 'caregiver']],
    [sibling, ['other-child']],
  ]);
  await patch(
    'syn.intake',
    `/intake/reports/${id}`,
    {
      reporterRole: 'anonymous',
      reporterName: null,
      incidentDate: dateAgo(2),
      incidentLocation: 'SYN SCN family home',
      incidentAddress: ADDRESS.home,
      narrative:
        'SYN SCN narrative: a caller who asked not to be named saw bruises on the child at school ' +
        'and says the child is often left alone in the evening.',
      historyClearanceInfo: 'SYN SCN: one prior screened-out report in 2024; no open cases.',
    },
    view.version,
  );
  // An agency without the explicit biological codes (CPS-004) records the general one instead.
  const rel = (a, b, type, isCaregiver = false, general = 'parent') =>
    post('syn.intake', `/intake/reports/${id}/relationships`, {
      personAId: a,
      personBId: b,
      type,
      isCaregiver,
    }).catch(() =>
      post('syn.intake', `/intake/reports/${id}/relationships`, {
        personAId: a,
        personBId: b,
        type: general,
        isCaregiver,
      }),
    );
  await rel(mother, kids, 'biological-mother', true);
  await rel(father, kids, 'biological-father', true);
  await rel(sibling, kids, 'sibling', false, 'other');
  await rel(mother, father, 'spouse', false, 'other');
  const fresh = await get('syn.intake', `/intake/reports/${id}`);
  const subtype = (type) => fresh.sdm?.subtypes?.[type]?.[0]?.key;
  await post('syn.intake', `/intake/reports/${id}/allegations`, {
    victimParticipantId: part(fresh, kids),
    maltreatorParticipantId: part(fresh, mother),
    type: 'physical-abuse',
    ...(subtype('physical-abuse') ? { subtype: subtype('physical-abuse') } : {}),
    incidentDate: dateAgo(2),
    incidentLocation: 'SYN SCN school playground',
    incidentAddress: ADDRESS.school,
  });
  await post('syn.intake', `/intake/reports/${id}/allegations`, {
    victimParticipantId: part(fresh, kids),
    maltreatorParticipantId: part(fresh, mother),
    type: 'neglect',
    ...(subtype('neglect') ? { subtype: subtype('neglect') } : {}),
    incidentDate: dateAgo(5),
  });
  const done = await get('syn.intake', `/intake/reports/${id}`);
  return { reportNumber: done.reportNumber, signIn: 'syn.intake', open: `${WEB}/app/intake/reports/${id}` };
}

/** A report sent to the supervisor, waiting for the screening decision. */
async function pendingApproval(kids, mother) {
  const { id, view } = await draftWith([
    [kids, ['alleged-victim']],
    [mother, ['alleged-maltreator']],
  ]);
  await patch(
    'syn.intake',
    `/intake/reports/${id}`,
    {
      reporterName: 'SYN SCN Teacher',
      reporterRole: 'education',
      incidentDate: dateAgo(1),
      incidentLocation: 'SYN SCN family home',
      narrative: 'SYN SCN narrative: the teacher reports the child arrived hungry three days running.',
      historyClearanceInfo: 'SYN SCN: no prior CPS history found.',
    },
    view.version,
  );
  const fresh = await get('syn.intake', `/intake/reports/${id}`);
  await post('syn.intake', `/intake/reports/${id}/allegations`, {
    victimParticipantId: part(fresh, kids),
    maltreatorParticipantId: part(fresh, mother),
    type: 'neglect',
    ...(fresh.sdm?.subtypes?.neglect?.[0]?.key ? { subtype: fresh.sdm.subtypes.neglect[0].key } : {}),
    incidentDate: dateAgo(1),
  });
  await put(
    'syn.intake',
    `/intake/reports/${id}/sdm`,
    { answers: { ...SDM_NO, 'gn-supervision': true } },
    (await get('syn.intake', `/intake/reports/${id}`)).version,
  );
  await post(
    'syn.intake',
    `/intake/reports/${id}/transitions/submit`,
    { supervisorId: await userId('syn.supervisor') },
    { ifMatch: (await get('syn.intake', `/intake/reports/${id}`)).version },
  );
  return {
    reportNumber: fresh.reportNumber,
    signIn: 'syn.supervisor',
    open: `${WEB}/app/intake/reports/${id}`,
  };
}

/** SAFE-C answers: every danger "no" except those given, for the child on the day. */
function safeC(child, day, yes = [], decision = 'safe') {
  const answers = {
    ...Object.fromEntries(Array.from({ length: 18 }, (_, i) => [`d${i + 1}`, 'no'])),
    children: [{ child }],
    initiatedOn: `${day}T09:00`,
    completedOn: `${day}T10:30`,
    ...(decision ? { safetyDecision: decision } : {}),
    caseworkerComments: 'SYN SCN: assessment for the UI tour.',
  };
  for (const d of yes) answers[d] = 'yes';
  return answers;
}

/** A contact note at `when` (an instant; a CPS case refuses one before the report was received). */
const visit = (who, subjects, when, narrative, type = 'home-visit') => ({
  type,
  participantPersonIds: who,
  purposes: ['cps'],
  ...noteFields(when, subjects),
  narrative,
});
const now = () => new Date().toISOString();
const daysBack = (n) => new Date(Date.now() - n * 86_400_000).toISOString();

/** A screened-in report, accepted: relationships, contact notes and two SAFE-C assessments. */
async function cpsCase(kids, mother, father) {
  const { investigationId: id } = await screenedIn(
    [
      [kids, ['alleged-victim']],
      [mother, ['alleged-maltreator']],
      [father, ['parent']],
    ],
    [[kids, mother, 'neglect']],
    'SYN SCN narrative: the school nurse reports the child is often left alone and unfed.',
    { 'gn-supervision': true, 'md-severity': true },
  );
  await post('syn.caseworker', `${inv(id)}/transitions/accept`);
  for (const parent of [mother, father])
    await post('syn.caseworker', `${inv(id)}/relationships`, {
      personAId: parent,
      personBId: kids,
      type: 'parent',
    });
  const everyone = [kids, mother, father];
  const first = await post(
    'syn.caseworker',
    `${inv(id)}/contacts`,
    visit(
      everyone,
      [kids],
      now(),
      'SYN SCN initial face-to-face: the child was seen alone; bruises photographed.',
      'initial-face-to-face',
    ),
  );
  await post(
    'syn.caseworker',
    `${inv(id)}/contacts`,
    visit([mother], [kids], now(), 'SYN SCN phone call with the mother.', 'phone'),
  );
  await post(
    'syn.caseworker',
    `${inv(id)}/contacts`,
    visit(everyone, [kids], now(), 'SYN SCN home visit: safety plan reviewed.'),
  );
  const noteId = first.contactId ?? first.id;
  if (noteId) await post('syn.caseworker', `${inv(id)}/contacts/${noteId}/pin`).catch(() => undefined);
  // A draft to try Clear selection on (CW-ASMT-008), and one sent to the supervisor (CW-ASMT-011).
  await post('syn.caseworker', `${inv(id)}/assessments`, {
    type: 'safe-c',
    childPersonId: kids,
    // Half done, as a worker leaves it: the first five dangers answered (one Yes), no decision yet.
    answers: Object.fromEntries(
      Object.entries(safeC(kids, dateAgo(0), ['d3'], null)).filter(([k]) => !/^d([6-9]|1\d)$/.test(k)),
    ),
    draft: true,
  });
  await post('syn.caseworker', `${inv(id)}/assessments`, {
    type: 'safe-c',
    childPersonId: kids,
    answers: safeC(kids, dateAgo(1), [], null),
    supervisorId: await userId('syn.supervisor'),
  });
  const c = await get('syn.caseworker', inv(id));
  return {
    caseNumber: c.caseNumber,
    signIn: 'syn.caseworker (supervisor: syn.supervisor)',
    open: `${WEB}/app/investigation/cases/${id}`,
  };
}

/** Through Case Connect to an in-home service case with a draft service plan and contact notes. */
async function serviceCase(kids, mother) {
  const { investigationId: id } = await screenedIn(
    [
      [kids, ['alleged-victim']],
      [mother, ['alleged-maltreator']],
    ],
    [[kids, mother, 'neglect']],
    'SYN SCN narrative: the child was left alone for two days.',
    { 'gn-supervision': true, 'md-severity': true },
  );
  await post('syn.caseworker', `${inv(id)}/transitions/accept`);
  const sa = await post('syn.caseworker', `${inv(id)}/assessments`, {
    type: 'safe-c',
    childPersonId: kids,
    answers: {
      ...safeC(kids, dateAgo(1), ['d10'], 'unsafe'),
      d10Comment: 'SYN SCN: the child was left alone with no substitute caregiver.',
      cannotAddress: true,
      plan: [
        {
          source: 'd10',
          specific: 'SYN SCN: no supervision of the child',
          action: 'SYN SCN: in-home safety plan with a relative caregiver',
          completeBy: dateAgo(0),
          responsible: 'SYN SCN agency caseworker',
          reevaluateOn: dateAgo(0),
        },
      ],
      signers: [{ name: 'SYN SCN Parent', title: 'Parent', signedOn: dateAgo(1), refused: true }],
    },
  });
  if (sa.status === 'submitted')
    await approve(['syn.supervisor', 'syn.director'], 'investigation.assessment', [sa.id]);
  await post('syn.caseworker', `${inv(id)}/requests`, {
    kind: 'service-connection',
    note: 'SYN SCN: ongoing in-home services',
  });
  await approve(['syn.director', 'syn.supervisor'], 'investigation.case-request', [id]);
  const caseId = (await get('syn.caseworker', inv(id))).connectedServiceCase.id;
  await post('syn.supervisor', `/casework/cases/${caseId}/transitions/assign`, {
    workerId: await userId('syn.caseworker'),
  });
  const c = await get('syn.caseworker', `/casework/cases/${caseId}`);
  const members = (c.members ?? []).map((m) => m.personId);
  const plan = await post('syn.caseworker', `/casework/cases/${caseId}/plans`, {
    name: 'SYN SCN Tour Family Service Plan',
    startOn: dateAgo(1),
    endOn: dateAgo(-180),
    beneficiaryPersonIds: members,
  });
  const add = async (body) => (await post('syn.caseworker', `/casework/plans/${plan.id}/items`, body)).id;
  const goal = await add({
    kind: 'goal',
    code: 'safely-at-home',
    status: 'in-progress',
    text: 'SYN SCN: the child stays safely at home',
  });
  const housing = await add({
    kind: 'objective',
    parentId: goal,
    status: 'achieved',
    text: 'SYN SCN: stable housing',
  });
  await add({
    kind: 'action',
    parentId: housing,
    status: 'achieved',
    text: 'SYN SCN: secure stable housing',
    responsible: 'Caseworker',
    beneficiaryPersonIds: members,
    responsiblePersonId: members.at(-1),
    startOn: dateAgo(1),
    endOn: dateAgo(-30),
  });
  const supervision = await add({
    kind: 'objective',
    parentId: goal,
    status: 'in-progress',
    text: 'SYN SCN: supervision arranged every day',
  });
  await add({
    kind: 'action',
    parentId: supervision,
    status: 'in-progress',
    text: 'SYN SCN: referral to in-home parenting support',
    responsible: 'Caseworker',
    beneficiaryPersonIds: members,
    responsiblePersonId: members.at(-1),
    startOn: dateAgo(1),
    endOn: dateAgo(-90),
  });
  for (const [daysAgo, text] of [
    [2, 'SYN SCN home visit: the relative caregiver is in place.'],
    [1, 'SYN SCN call with the parenting support provider.'],
  ])
    await post('syn.caseworker', `/casework/cases/${caseId}/contacts`, {
      ...visit(members, [kids], daysBack(daysAgo), text),
      purposes: ['caseworker-visit'],
    });
  return { caseNumber: c.caseNumber, signIn: 'syn.caseworker', open: `${WEB}/app/casework/cases/${caseId}` };
}

export async function uiTour() {
  const marker = await finishedChild(
    'SYN SCN Avery',
    FAMILY,
    `SELECT 1 FROM intake.report_participant WHERE person_id = $1 AND deleted_at IS NULL`,
  );
  // TOUR_STAGES=4 (or 1,4) builds only those stages, for the family's existing people.
  const only = (process.env.TOUR_STAGES ?? '').split(',').filter(Boolean);
  if (marker && !only.length) {
    const rows = await tenant(
      `SELECT r.report_number, r.status FROM intake.report r JOIN intake.report_participant p ON p.report_id = r.id
        WHERE p.person_id = $1 AND r.deleted_at IS NULL ORDER BY r.created_at`,
      [marker],
    );
    return {
      family: FAMILY,
      existing: true,
      reports: rows,
      hint: 'SCN_SUFFIX=<letters> builds another tour',
    };
  }
  const existing = async (given) =>
    (
      await tenant(
        `SELECT id FROM person.person WHERE given_name = $1 AND family_name = $2 AND deleted_at IS NULL
          ORDER BY created_at DESC LIMIT 1`,
        [given, FAMILY],
      )
    )[0]?.id;
  const reuse = only.length && marker;
  const kids = reuse ? marker : await citizenChild('SYN SCN Avery', FAMILY, '2017-03-03');
  const mother =
    (reuse && (await existing('SYN SCN Jordan'))) || (await person('SYN SCN Jordan', FAMILY, '1988-07-07'));
  const father =
    (reuse && (await existing('SYN SCN Casey'))) || (await person('SYN SCN Casey', FAMILY, '1986-09-09'));
  const sibling =
    (reuse && (await existing('SYN SCN Sam'))) || (await person('SYN SCN Sam', FAMILY, '2020-01-15'));
  const out = [];
  const wanted = (n) => !only.length || only.includes(String(n));
  const stageIf = (n, name, work) => (wanted(n) ? stage(out, name, work) : undefined);
  await stageIf(1, '1 intake draft, fully filled (CPS-035..038)', () =>
    fullDraft(kids, mother, father, sibling),
  );
  await stageIf(2, '2 intake draft to delete (CPS-040)', async () => {
    const { id, view } = await draftWith([[sibling, ['other-child']]]);
    return { reportNumber: view.reportNumber, signIn: 'syn.intake', open: `${WEB}/app/intake/reports/${id}` };
  });
  await stageIf(3, '3 intake waiting for screening decision', () => pendingApproval(kids, mother));
  await stageIf(4, '4 CPS investigation: contacts, SAFE-C draft and SAFE-C to approve', () =>
    cpsCase(kids, mother, father),
  );
  await stageIf(5, '5 service case: draft service plan, contact notes', () => serviceCase(kids, mother));
  return { family: FAMILY, stages: out };
}
