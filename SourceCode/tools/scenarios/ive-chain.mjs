// The IV-E foster care chain of tools/seed-scenarios-dev.mjs (local dev stack only).
import {
  approve,
  citizenChild,
  dateAgo,
  get,
  inv,
  noon,
  person,
  post,
  put,
  screenedIn,
  tenant,
  today,
  userId,
} from './dev-stack.mjs';
// ---------------------------------------------------------------------------------------------
// IV-E foster care chain: report → accepted Unsafe SAFE-C → case → removal → court order →
// placement → determination.
const SIGNATURE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

/** Worksheet v3 answers (CJAMS steps), as the integration suites use them. */
const worksheetV3 = (parent, lastLivedWithOn) => ({
  householdSize: 3,
  monthlyIncome: 400,
  countableAssets: 500,
  agencyResponsible: 'yes',
  citizenshipVerified: 'SYN SCN birth certificate',
  ageVerified: 'SYN SCN birth certificate',
  assetVerified: 'SYN SCN client reported',
  ssiVerified: 'SYN SCN not receiving',
  financialInfo: 'yes',
  financialVerified: 'SYN SCN case record',
  ctwSubject: parent,
  deprivation: [{ parent, deprived: 'yes', factor: 'absence', absenceReason: 'desertion' }],
  specifiedRelatives: [{ person: parent, lastLivedWithOn }],
});

/**
 * SAFE-C answers that make the child unsafe (cps-ir.safe-c v2): danger 10 (no supervision) Yes, its
 * safety plan row, the parent refusing to sign (a plan not signed by all parties is unsafe), and the
 * worker's "Child is unsafe" with the reason "Danger cannot be addressed via Safety Plan".
 */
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
      specific: 'SYN SCN Sasha: no supervision of the child',
      action: 'SYN SCN: the child is removed to a licensed foster home',
      completeBy: day,
      responsible: 'SYN SCN agency caseworker',
      reevaluateOn: day,
    },
  ],
  signers: [{ name: 'SYN SCN Sasha', title: 'Parent', signedOn: day, refused: true }],
  safetyDecision: 'unsafe',
  cannotAddress: true,
  caseworkerComments: 'SYN SCN: the child is unsafe; removal expected.',
});

/**
 * The Case Connect precondition (investigation.case-connect-prerequisites, check unsafe-safe-c): a
 * SAFE-C with the outcome Unsafe, sent by the caseworker and accepted by the supervisor from the
 * Approvals list. Done whether or not the agency's rule blocks; harmless when it does not.
 */
export async function unsafeSafetyAssessment(investigationId, child) {
  const sent = await post('syn.caseworker', `${inv(investigationId)}/assessments`, {
    type: 'safe-c',
    childPersonId: child,
    answers: safeCUnsafe(child, dateAgo(1)),
  });
  if (sent.result !== 'unsafe') throw new Error(`Safety assessment result ${sent.result}, expected unsafe`);
  if (sent.status === 'submitted')
    await approve(['syn.supervisor', 'syn.director'], 'investigation.assessment', [sent.id]);
  const saved = (await get('syn.caseworker', inv(investigationId))).assessments?.find(
    (a) => a.id === sent.id,
  );
  if (saved && !['approved', 'completed'].includes(saved.status))
    throw new Error(`Safety assessment ${sent.id} is ${saved.status}, not accepted`);
  return sent.id;
}

async function provider(name) {
  const list = await get('syn.caseworker', '/provider/providers');
  const p = list.find((x) => x.name === name);
  if (!p) throw new Error(`Provider ${name} not found; run tools/seed-dev.mjs`);
  return p.id;
}

/**
 * The chain up to an approved IV-E foster care initial determination. Dates are YYYY-MM-DD days:
 * `removedOn` (removal and placement), `orderOn` (the shelter care order: contrary to the welfare
 * and reasonable efforts). Returns the ids.
 */
export async function fosterCareChain({
  familyName,
  childGiven,
  childBirth,
  removedOn,
  orderOn,
  setting,
  providerName,
}) {
  const child = await citizenChild(childGiven, familyName, childBirth);
  const parent = await person('SYN SCN Sasha', familyName, '1988-04-04');
  const { investigationId } = await screenedIn(
    [
      [child, ['alleged-victim']],
      [parent, ['alleged-maltreator']],
    ],
    [[child, parent, 'neglect']],
    'SYN SCN narrative: the child was left alone for two days.',
    { 'gn-supervision': true, 'md-severity': true },
  );
  await post('syn.caseworker', `${inv(investigationId)}/transitions/accept`);
  // Case Connect needs an accepted Unsafe SAFE-C where the agency's rule blocks (it does locally).
  const safetyAssessment = await unsafeSafetyAssessment(investigationId, child);
  await post('syn.caseworker', `${inv(investigationId)}/requests`, {
    kind: 'service-connection',
    note: 'SYN SCN: removal expected',
  });
  await approve(['syn.director'], 'investigation.case-request', [investigationId]);
  const caseId = (await get('syn.caseworker', inv(investigationId))).connectedServiceCase.id;
  await post('syn.supervisor', `/casework/cases/${caseId}/transitions/assign`, {
    workerId: await userId('syn.caseworker'),
  });
  const removedAt = noon(removedOn);
  const removal = (
    await post('syn.caseworker', `/casework/cases/${caseId}/removals`, {
      childPersonId: child,
      removedAt,
      manner: 'court-ordered',
      reasons: ['neglect'],
      caretakerStructure: 'single-female',
      legalCustody: 'agency',
      circumstances: 'SYN SCN: removed after the child was found alone.',
      noUnsafeReason: 'SYN SCN: emergency removal before the safety assessment.',
    })
  ).id;
  // The Removal Start Date Checklist (casework.removal-start-checklist) needs an active legal
  // custody record in Court before the removal goes to the supervisor.
  await post('syn.caseworker', `/court/cases/${caseId}/custody`, {
    childPersonId: child,
    custodian: 'agency',
    fromOn: removedOn,
  });
  await post('syn.caseworker', `/casework/removals/${removal}/transitions/submit`);
  await approve(['syn.director', 'syn.supervisor'], 'casework.removal', [removal, caseId]);
  // The court order: petition, shelter care hearing held on the order day, order.
  const petition = (
    await post('syn.caseworker', `/court/cases/${caseId}/petitions`, {
      childPersonId: child,
      type: 'cina',
      filedOn: removedOn,
      court: 'SYN SCN Court',
    })
  ).id;
  const hearing = (
    await post('syn.caseworker', `/court/petitions/${petition}/hearings`, {
      type: 'shelter',
      scheduledAt: noon(orderOn),
    })
  ).id;
  await post('syn.caseworker', `/court/hearings/${hearing}/outcome`, {
    status: 'held',
    heldAt: noon(orderOn),
  });
  await post('syn.caseworker', `/court/hearings/${hearing}/order`, {
    orderedOn: orderOn,
    type: 'shelter-care',
    contraryToWelfare: true,
    reasonableEffortsPrevent: true,
  });
  // The placement opens the IV-E episode (episode start: removal and placement approved).
  const providerId = await provider(providerName);
  await post('syn.caseworker', `/casework/removals/${removal}/placements`, {
    providerId,
    setting,
    startAt: removedAt,
    justification: 'SYN SCN: no relative available on the night of removal.',
  });
  await approve(['syn.supervisor', 'syn.director'], 'casework.placement', [caseId, removal, child]);
  const [det] = await tenant(
    `SELECT id FROM eligibility.ive_determination
      WHERE child_person_id = $1 AND period_no = 0 AND type = 'foster-care'`,
    [child],
  );
  if (!det) throw new Error('The IV-E determination did not open on the placement approval');
  const ive = det.id;
  const base = `/eligibility/determinations/${ive}`;
  await post('syn.ivesup', `${base}/transitions/assign`, { specialistId: await userId('syn.ivespec') });
  const opened = await get('syn.ivespec', base);
  await put('syn.ivespec', `${base}/worksheet`, { answers: worksheetV3(parent, removedOn) }, opened.version);
  await post('syn.ivespec', `${base}/determine`);
  const determined = await get('syn.ivespec', base);
  if (!determined.outcome?.startsWith('eligible'))
    throw new Error(
      `IV-E outcome ${determined.outcome}: ${JSON.stringify(determined.components?.map((c) => [c.key, c.result]))}`,
    );
  await post('syn.ivespec', `${base}/transitions/submit`, {
    narrative: 'SYN SCN: all components met.',
    signature: SIGNATURE,
    signedOn: today(),
  });
  await post('syn.ivesup', `${base}/review`, {
    decision: 'approve',
    comments: 'SYN SCN: reviewed',
    signature: SIGNATURE,
    signedOn: today(),
  });
  const approved = await get('syn.ivesup', base);
  return {
    child,
    parent,
    investigationId,
    safetyAssessment,
    caseId,
    removal,
    providerId,
    ive,
    determination: approved,
  };
}

export async function caseNumber(caseId) {
  const [row] = await tenant(`SELECT case_number FROM casework.service_case WHERE id = $1`, [caseId]);
  return row?.case_number ?? null;
}

export const IVE_APPROVED = `SELECT 1 FROM eligibility.ive_determination
  WHERE child_person_id = $1 AND period_no = 0 AND status = 'approved'`;
export const ADOPTION_IVE_OPEN = `SELECT 1 FROM eligibility.assistance_determination
  WHERE bio_child_person_id = $1 AND program = 'adoption' AND specialist_id IS NOT NULL`;

/** An existing scenario: its child's IV-E determinations and case. */
export async function existingIve(label, childId) {
  const rows = await tenant(
    `SELECT d.id, d.period_no, d.status, d.outcome, d.case_id,
            (SELECT c.case_number FROM casework.service_case c WHERE c.id = d.case_id) AS case_number
       FROM eligibility.ive_determination d
      WHERE d.child_person_id = $1 ORDER BY d.period_no`,
    [childId],
  );
  return { label, existing: true, child: childId, determinations: rows };
}
