// LOCAL dev stack only (the dev-stack helpers refuse any other host). A walk of the in-home path:
// report → screened in → CPS investigation → accepted Unsafe SAFE-C → Case Connect → service case,
// then the service case's closure checklist. Synthetic data (SYN SCN).
//   node tools/scenarios/svc-walk.mjs            # build a new family and stop at the service case
//   node tools/scenarios/svc-walk.mjs <caseId>   # print an existing service case's checklist
//   node tools/scenarios/svc-walk.mjs close <caseId>  # service plan, confirm persons, closure
//   node tools/scenarios/svc-walk.mjs cps <investigationId> [do]  # CPS completion checklist (do: complete it)
import {
  approve,
  db,
  citizenChild,
  dateAgo,
  get,
  inv,
  person,
  post,
  put,
  screenedIn,
  SUFFIX,
  userId,
} from './dev-stack.mjs';

const safeCUnsafe = (child, day) => ({
  ...Object.fromEntries(Array.from({ length: 18 }, (_, i) => [`d${i + 1}`, 'no'])),
  children: [{ child }],
  initiatedOn: `${day}T09:00`,
  completedOn: `${day}T10:30`,
  d10: 'yes',
  d10Comment: 'SYN SCN: the child was left alone for two days with no substitute caregiver.',
  plan: [
    {
      source: 'd10',
      specific: 'SYN SCN: no supervision of the child',
      action: 'SYN SCN: in-home safety plan with a relative caregiver',
      completeBy: day,
      responsible: 'SYN SCN agency caseworker',
      reevaluateOn: day,
    },
  ],
  signers: [{ name: 'SYN SCN Parent', title: 'Parent', signedOn: day, refused: true }],
  safetyDecision: 'unsafe',
  cannotAddress: true,
  caseworkerComments: 'SYN SCN: unsafe; ongoing services needed.',
});

async function report(caseId) {
  const c = await get('syn.caseworker', `/casework/cases/${caseId}`);
  console.log(`\nService case ${c.caseNumber ?? c.id} (${c.id}) status=${c.status}`);
  console.log('available actions:', (c.availableActions ?? []).join(', ') || '(none)');
  console.log('closure checklist:');
  for (const k of c.closureChecks ?? [])
    console.log(`  [${k.met ? 'x' : ' '}] ${k.label} — ${k.detail ?? ''}`);
  console.log('closure record required:', c.closureRecordRequired);
  return c;
}

/** What the screens do to close an in-home service case, step by step, printing the checklist. */
async function close(caseId) {
  const c0 = await report(caseId);
  const supervisorId = await userId('syn.supervisor');
  const memberIds = (c0.members ?? []).map((m) => m.personId);
  if (!c0.plan || c0.plan.status !== 'approved') {
    // A draft left by an earlier run is reused; otherwise a new version is started.
    const plan =
      c0.plan && c0.plan.status === 'draft'
        ? c0.plan
        : await post('syn.caseworker', `/casework/cases/${caseId}/plans`, {
            name: 'SYN SCN Family Service Plan',
            startOn: dateAgo(1),
            endOn: dateAgo(-180),
            beneficiaryPersonIds: memberIds,
          });
    const add = async (body) => (await post('syn.caseworker', `/casework/plans/${plan.id}/items`, body)).id;
    if (!(plan.items ?? []).length) {
      const goal = await add({
        kind: 'goal',
        code: 'safely-at-home',
        status: 'in-progress',
        text: 'SYN SCN: the child stays safely at home',
      });
      const objective = await add({
        kind: 'objective',
        parentId: goal,
        status: 'in-progress',
        text: 'SYN SCN: supervision arranged every day',
      });
      await add({
        kind: 'action',
        parentId: objective,
        status: 'in-progress',
        text: 'SYN SCN: referral to in-home parenting support',
        responsible: 'Caseworker',
        beneficiaryPersonIds: memberIds,
        responsiblePersonId: memberIds.at(-1),
        startOn: dateAgo(1),
        endOn: dateAgo(-90),
      });
    }
    // Each child on the case needs a candidacy determination before the plan can be sent.
    const children = (c0.members ?? []).filter(
      (m) => m.person?.birthDate && m.person.birthDate > dateAgo(18 * 365),
    );
    for (const ch of children)
      await put(
        'syn.caseworker',
        `/casework/plans/${plan.id}/candidacy/${ch.personId}`,
        {
          track: 'traditional',
          candidate: false,
          determinedOn: dateAgo(1),
          criteria: ['prior-child-welfare'],
          ebpReferral: false,
          familyFirstAttested: false,
        },
        0,
      );
    const fresh = (await get('syn.caseworker', `/casework/cases/${caseId}`)).plan;
    await put(
      'syn.caseworker',
      `/casework/plans/${plan.id}/candidacy`,
      {
        answers: {
          candidate: false,
          criterion: 'prior-child-welfare',
          practice: 'in-home-parent-skills',
          rationale: 'SYN SCN: in-home services; no removal planned.',
        },
      },
      fresh.version,
    );
    await post('syn.caseworker', `/casework/plans/${plan.id}/transitions/submit`, { supervisorId });
    console.log(
      '\nservice plan sent; approved as',
      await approve(['syn.supervisor', 'syn.director'], 'casework.service-plan', [plan.id, caseId]),
    );
    await report(caseId);
  }
  for (const m of c0.members ?? [])
    if (!m.confirmedAt)
      await post('syn.caseworker', `/casework/cases/${caseId}/members/${m.personId}/confirm`);
  console.log('\npersons confirmed');
  await report(caseId);
  await post('syn.caseworker', `/casework/cases/${caseId}/transitions/request-closure`, {
    status: 'closed',
    decision: 'close-case',
    supervisorId,
  });
  console.log(
    '\nclosure requested; approving as',
    await approve(['syn.supervisor', 'syn.director'], 'casework.closure', [caseId]),
  );
  await report(caseId);
}

async function cpsReport(id) {
  const c = await get('syn.caseworker', inv(id));
  console.log(
    `\nCPS case ${c.caseNumber ?? id} status=${c.status}; actions: ${(c.availableActions ?? []).join(', ') || '(none)'}`,
  );
  for (const k of c.prerequisites ?? [])
    console.log(`  [${k.met ? 'x' : ' '}] ${k.label} — ${k.detail ?? ''}`);
  return c;
}

const [first, second, third] = process.argv.slice(2);
if (first === 'cps') {
  await cpsReport(second);
  if (third === 'do') await import('./svc-walk-cps.mjs').then((m) => m.completeCps(second, cpsReport));
} else if (first === 'close') {
  await close(second);
} else if (first) {
  await report(first);
} else {
  const family = `Walk${SUFFIX}`;
  const child = await citizenChild('SYN SCN Riley', family, '2018-05-05');
  const parent = await person('SYN SCN Parent', family, '1990-02-02');
  const { report: reportId, investigationId } = await screenedIn(
    [
      [child, ['alleged-victim']],
      [parent, ['alleged-maltreator']],
    ],
    [[child, parent, 'neglect']],
    'SYN SCN narrative: the child was left alone for two days.',
    { 'gn-supervision': true, 'md-severity': true },
  );
  console.log('report', reportId, '→ investigation', investigationId);
  await post('syn.caseworker', `${inv(investigationId)}/transitions/accept`);
  const sa = await post('syn.caseworker', `${inv(investigationId)}/assessments`, {
    type: 'safe-c',
    childPersonId: child,
    answers: safeCUnsafe(child, dateAgo(1)),
  });
  if (sa.status === 'submitted')
    await approve(['syn.supervisor', 'syn.director'], 'investigation.assessment', [sa.id]);
  console.log('Safety assessment', sa.result, sa.status);
  await post('syn.caseworker', `${inv(investigationId)}/requests`, {
    kind: 'service-connection',
    note: 'SYN SCN: ongoing in-home services',
  });
  await approve(['syn.director', 'syn.supervisor'], 'investigation.case-request', [investigationId]);
  const caseId = (await get('syn.caseworker', inv(investigationId))).connectedServiceCase.id;
  await post('syn.supervisor', `/casework/cases/${caseId}/transitions/assign`, {
    workerId: await userId('syn.caseworker'),
  });
  const i = await get('syn.caseworker', inv(investigationId));
  console.log(
    `investigation ${i.caseNumber ?? investigationId} status=${i.status}; actions: ${(i.availableActions ?? []).join(', ')}`,
  );
  await report(caseId);
}
// The dev-stack helpers keep a database connection open; close it so the script ends.
await db.end();
