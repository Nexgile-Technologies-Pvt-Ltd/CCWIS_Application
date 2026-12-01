// APX-21, APX-22, APX-23 scenarios of tools/seed-scenarios-dev.mjs (local dev stack only).
import {
  SUFFIX,
  finishedChild,
  get,
  inv,
  noteFields,
  person,
  post,
  retainSexualAbuse,
  screenedIn,
  tenant,
} from './dev-stack.mjs';
// ---------------------------------------------------------------------------------------------
// APX-21, APX-22, APX-23: CPS cases past retention (SuperUserExpungement TC001, TC002)

/** A completed IR case: a child, two alleged maltreators, each with sexual and physical abuse. */
async function completedCpsCase(familyName, findings) {
  const child = await person('SYN SCN Robin', familyName, '2016-04-04');
  const m1 = await person('SYN SCN Sam', familyName, '1984-02-02');
  const m2 = await person('SYN SCN Alex', familyName, '1986-06-06');
  const { investigationId: id } = await screenedIn(
    [
      [child, ['alleged-victim']],
      [m1, ['alleged-maltreator']],
      [m2, ['alleged-maltreator']],
    ],
    [
      [child, m1, 'sexual-abuse'],
      [child, m1, 'physical-abuse'],
      [child, m2, 'sexual-abuse'],
      [child, m2, 'physical-abuse'],
    ],
    'SYN SCN narrative for a retention and expungement scenario.',
    { 'sa-molestation': true },
  );
  await post('syn.caseworker', `${inv(id)}/transitions/accept`);
  for (const m of [m1, m2])
    await post('syn.caseworker', `${inv(id)}/relationships`, {
      personAId: m,
      personBId: child,
      type: 'parent',
    });
  await post('syn.caseworker', `${inv(id)}/contacts`, {
    type: 'home-visit',
    participantPersonIds: [child, m1, m2],
    purposes: ['cps'],
    ...noteFields(new Date().toISOString(), [child]),
    narrative: 'SYN SCN visit.',
  });
  await post('syn.caseworker', `${inv(id)}/assessments`, {
    type: 'safety',
    childPersonId: child,
    answers: { threatNone: true, decision: 'safe' },
  });
  await post('syn.caseworker', `${inv(id)}/assessments`, {
    type: 'risk',
    answers: { priorReports: 0, youngestChildAge: 9, riskLevel: 'low' },
  });
  await approveAll('syn.supervisor', id);
  const open = await get('syn.caseworker', inv(id));
  const allegations = {};
  for (const a of open.allegations) {
    const key = `${a.maltreatorPersonId === m1 ? 'm1' : 'm2'}-${a.type.split('-')[0]}`;
    allegations[key] = a.id;
    await post('syn.caseworker', `${inv(id)}/findings`, {
      allegationId: a.id,
      finding: findings[key],
      rationale: 'SYN SCN rationale for the finding.',
    });
  }
  // The agency setting investigation.completion-settings `persons-confirmed` (on by default).
  for (const p of [child, m1, m2]) await post('syn.caseworker', `${inv(id)}/participants/${p}/confirm`);
  await post('syn.caseworker', `${inv(id)}/transitions/request-completion`, {
    status: 'completed',
    recommendation: 'recommend-for-closure',
  });
  await approveAll('syn.supervisor', id);
  const done = await get('syn.supervisor', inv(id));
  if (done.status !== 'completed') throw new Error(`${done.caseNumber} is ${done.status}, not completed`);
  return { id, caseNumber: done.caseNumber, child, m1, m2, allegations };
}

/** Every pending approval of the record (assessments, completion), as the supervisor. */
async function approveAll(user, id) {
  const list = await get(user, '/work/approvals');
  for (const item of list.filter((a) => a.link?.includes(id)))
    await post(
      user,
      `/work/approvals/${item.id}/decide`,
      { decision: 'approve', note: 'SYN SCN review note' },
      {
        ifMatch: item.version,
      },
    );
}

/** BACKDATE (SQL): the allegations' retention dates move to yesterday, so they are due. */
async function retentionDue(c, keys) {
  await tenant(
    `UPDATE investigation.allegation_finding
        SET expungement_eligible_on = (now() AT TIME ZONE 'America/Chicago')::date - 1
      WHERE investigation_id = $1 AND allegation_id = ANY($2::uuid[])`,
    [c.id, keys.map((k) => c.allegations[k])],
  );
}

const FINDINGS = {
  // TC002: maltreator 1 ruled out (2 years); maltreator 2 indicated (25 years).
  'm1-sexual': 'ruled-out',
  'm1-physical': 'ruled-out',
  'm2-sexual': 'ruled-out',
  'm2-physical': 'indicated',
};

async function apxScenario(label, familyName, due, expunge) {
  const existing = await finishedChild(
    'SYN SCN Robin',
    familyName,
    `SELECT 1 FROM investigation.participant p JOIN investigation.investigation i ON i.id = p.investigation_id
      WHERE p.person_id = $1 AND i.status IN ('completed', 'expunged')
        AND EXISTS (SELECT 1 FROM investigation.allegation_finding f WHERE f.investigation_id = i.id
                     AND f.expungement_eligible_on < (now() AT TIME ZONE 'America/Chicago')::date + 1)`,
  );
  if (existing) {
    const [row] = await tenant(
      `SELECT i.id, i.case_number, i.status FROM investigation.investigation i
         JOIN investigation.participant p ON p.investigation_id = i.id
        WHERE p.person_id = $1 LIMIT 1`,
      [existing],
    );
    return { label, existing: true, ...row };
  }
  const c = await completedCpsCase(familyName, FINDINGS);
  await retentionDue(c, due);
  const review = (await get('syn.appeal', '/investigation/expungement-review')).find((r) => r.id === c.id);
  if (!review || review.state !== 'due')
    throw new Error(`${c.caseNumber} is not due in the retention review: ${JSON.stringify(review)}`);
  if (expunge)
    await post('syn.appeal', `${inv(c.id)}/transitions/expunge-retention`, {
      note: `SYN SCN retention review: ${expunge}`,
    });
  const after = await get(expunge === 'record expired' ? 'syn.expunge' : 'syn.supervisor', inv(c.id));
  return {
    label,
    id: c.id,
    case_number: c.caseNumber,
    status: after.status,
    review: { state: review.state, partial: review.partial, dueAllegations: review.dueAllegationIds?.length },
    backdated: due,
    people: { child: c.child, maltreator1: c.m1, maltreator2: c.m2 },
  };
}

export async function apx() {
  const s = SUFFIX;
  const retained = await retainSexualAbuse();
  const out = [
    await apxScenario(
      'APX-21/22 partial: maltreator 1 due, maltreator 2 not (left due, not expunged)',
      `SYN SCN Apxpartial${s}`,
      ['m1-sexual', 'm1-physical'],
      null,
    ),
    await apxScenario(
      'APX-21/22 whole record: every allegation due (left due, not expunged)',
      `SYN SCN Apxwhole${s}`,
      ['m1-sexual', 'm1-physical', 'm2-sexual', 'm2-physical'],
      null,
    ),
    await apxScenario(
      'APX-23 expunged record (whole record expunged by syn.appeal)',
      `SYN SCN Apxexpunged${s}`,
      ['m1-sexual', 'm1-physical', 'm2-sexual', 'm2-physical'],
      'record expired',
    ),
    await apxScenario(
      'APX-23 partly expunged record (maltreator 1 expunged by syn.appeal; sexual abuse kept for special users)',
      `SYN SCN Apxretained${s}`,
      ['m1-sexual', 'm1-physical'],
      'first maltreator expired',
    ),
  ];
  return { setting: `cps-ir.expunged-retained-types: ${retained}`, cases: out };
}
