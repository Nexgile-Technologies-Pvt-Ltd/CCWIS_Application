// IVE-AA-24 scenario of tools/seed-scenarios-dev.mjs (local dev stack only).
import {
  ADOPTION_DISCLOSURE_V2,
  SUFFIX,
  ago,
  approve,
  dateAgo,
  finishedChild,
  get,
  noteFields,
  post,
  put,
  tenant,
  userId,
} from './dev-stack.mjs';
import { ADOPTION_IVE_OPEN, caseNumber, existingIve, fosterCareChain } from './ive-chain.mjs';

/**
 * IVE-AA-24: the birth child's IV-E foster care determination approved, then TPR, adoption, break
 * the link; the adoption IV-E determination's Section B 4 inherits from it.
 */
export async function iveAa24() {
  const label = 'IVE-AA-24 adoption with an approved birth-child IV-E foster care determination';
  const familyName = `SYN SCN Iveadoption${SUFFIX}`;
  const adoptiveFamily = `SYN SCN Adoptivefield${SUFFIX}`;
  const found = await finishedChild('SYN SCN Rowan', familyName, ADOPTION_IVE_OPEN);
  if (found) {
    const rows = await tenant(
      `SELECT a.id, a.case_id, a.status, (SELECT c.case_number FROM casework.service_case c WHERE c.id = a.case_id) AS case_number
         FROM eligibility.assistance_determination a
        WHERE bio_child_person_id = $1 AND program = 'adoption'`,
      [found],
    );
    return { ...(await existingIve(label, found)), adoptionDeterminations: rows };
  }
  const removedOn = dateAgo(200);
  const c = await fosterCareChain({
    familyName,
    childGiven: 'SYN SCN Rowan',
    childBirth: '2019-03-03',
    removedOn,
    orderOn: removedOn,
    setting: 'pre-adoptive-home',
    providerName: 'SYN Foster Home Cedar',
  });
  const cw = 'syn.caseworker';
  const adoptionOf = async () => (await get(cw, `/casework/cases/${c.caseId}/adoptions`))[0];
  // Permanency plan with adoption as the concurrent goal.
  const plan = (
    await post(cw, `/casework/cases/${c.caseId}/permanency`, {
      childPersonId: c.child,
      primaryGoal: 'reunification',
      concurrentGoal: 'adoption',
      goalSetOn: dateAgo(170),
      // Increment 235 (B10): Parent 1 and the ten plan questions are needed to submit.
      parent1PersonId: c.parent,
    })
  ).id;
  const draft = (await get(cw, `/casework/cases/${c.caseId}/permanency`)).find((p) => p.id === plan);
  const answers = {};
  for (let n = 1; n <= 10; n++) {
    answers[`q${n}`] = n === 1 || n === 9 ? 'yes' : n === 7 ? 'no' : `SYN SCN: answer to question ${n}.`;
    answers[`q${n}Explanation`] = `SYN SCN: explanation for question ${n}.`;
  }
  await put(cw, `/casework/permanency/${plan}/questions`, { answers }, draft.version);
  await post(cw, `/casework/permanency/${plan}/transitions/submit`);
  await approve(['syn.director', 'syn.supervisor'], 'casework.permanency-plan', [c.caseId, plan]);
  const adoption = (await post(cw, `/casework/cases/${c.caseId}/adoptions`, { childPersonId: c.child })).id;
  const A = `/casework/adoptions/${adoption}`;
  await put(
    cw,
    `${A}/matching`,
    {
      diligentSearchOn: dateAgo(198),
      matchingReviewOn: dateAgo(197),
      recruitment: ['relative-search', 'state-exchange'],
      adoptiveProviderId: c.providerId,
      homeStudyApprovedOn: dateAgo(196),
      selectedOn: dateAgo(195),
    },
    (await adoptionOf()).version,
  );
  await post(cw, `${A}/transitions/match`);
  await put(
    cw,
    `${A}/family`,
    { maritalStatus: 'married-couple', relationship: ['foster-parent'], jurisdiction: 'intra' },
    (await adoptionOf()).version,
  );
  await post(cw, `${A}/transitions/place`);
  await put(
    cw,
    `${A}/disclosure`,
    {
      answers: {
        ...Object.fromEntries(
          ADOPTION_DISCLOSURE_V2.sections
            .flatMap((x) => x.fields)
            .filter((x) => x.type === 'radio')
            .map((x) => [x.key, 'yes']),
        ),
        disclosedOn: dateAgo(20),
        disclosedTo: 'SYN SCN Adoptive parents',
        completedBy: 'SYN Case Worker',
      },
    },
    (await adoptionOf()).version,
  );
  await post(cw, `${A}/disclosure/submit`);
  await approve(['syn.director', 'syn.supervisor'], 'casework.adoption-disclosure', [c.caseId, adoption]);
  for (const days of [150, 100, 40])
    await post(cw, `/casework/cases/${c.caseId}/contacts`, {
      type: 'home-visit',
      purpose: 'post-placement-visit',
      participantPersonIds: [c.child],
      inResidence: true,
      ...noteFields(ago(days), [c.child]),
      narrative: 'SYN SCN: the child is settled with the family.',
    });
  await post(cw, `/court/cases/${c.caseId}/parental-rights`, {
    childPersonId: c.child,
    parentPersonId: c.parent,
    status: 'terminated',
    effectiveOn: dateAgo(30),
  });
  const petition = (
    await post(cw, `/court/cases/${c.caseId}/petitions`, {
      childPersonId: c.child,
      type: 'adoption',
      filedOn: dateAgo(10),
      court: 'SYN SCN Juvenile Court',
    })
  ).id;
  const hearing = (
    await post(cw, `/court/petitions/${petition}/hearings`, {
      type: 'adoption',
      scheduledAt: ago(1),
      judge: 'SYN SCN Judge',
    })
  ).id;
  await post(cw, `/court/hearings/${hearing}/outcome`, { status: 'held', heldAt: ago(1) });
  await post(cw, `/court/hearings/${hearing}/order`, {
    orderedOn: dateAgo(1),
    type: 'adoption-decree',
    bestInterest: true,
  });
  await post(cw, `${A}/transitions/finalise`);
  // The exit from care (this tenant's finalisation does not end the removal).
  await post(cw, `/casework/removals/${c.removal}/transitions/request-exit`, {
    exitAt: ago(1 / 24),
    exitReason: 'adoption',
  });
  await approve(['syn.supervisor', 'syn.director'], 'casework.removal-exit', [c.caseId, c.removal]);
  await put(
    cw,
    `${A}/break-link`,
    {
      courtOrderOn: dateAgo(1),
      adoptiveGivenName: 'SYN SCN Rowan',
      adoptiveFamilyName: adoptiveFamily,
      agreementSignedOn: dateAgo(2),
    },
    (await adoptionOf()).version,
  );
  await post(cw, `${A}/break-link/submit`);
  await approve(['syn.director', 'syn.supervisor'], 'casework.break-the-link', [c.caseId, adoption]);
  const [aa] = await tenant(
    `SELECT id, case_id, status FROM eligibility.assistance_determination
      WHERE bio_child_person_id = $1 AND program = 'adoption' AND kind = 'initial'`,
    [c.child],
  );
  if (!aa) throw new Error('Break the link opened no adoption IV-E determination');
  await post('syn.ivesup', `/eligibility/assistance/${aa.id}/transitions/assign`, {
    specialistId: await userId('syn.ivespec'),
  });
  const view = await get('syn.ivespec', `/eligibility/assistance/${aa.id}`);
  return {
    label,
    birthChild: c.child,
    fosterCareCaseNumber: await caseNumber(c.caseId),
    fosterCareCaseId: c.caseId,
    removedOn,
    fosterCareDetermination: { id: c.ive, status: c.determination.status, outcome: c.determination.outcome },
    adoptionCaseNumber: await caseNumber(aa.case_id),
    adoptionCaseId: aa.case_id,
    adoptiveChild: `SYN SCN Rowan ${adoptiveFamily}`,
    adoptionDetermination: { id: aa.id, status: view.status, sectionB4: view.sectionB4 },
  };
}
