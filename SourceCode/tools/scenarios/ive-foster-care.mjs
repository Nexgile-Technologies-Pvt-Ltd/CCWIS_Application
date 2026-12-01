// IVE-FC-79 and IVE-FC-33 scenarios of tools/seed-scenarios-dev.mjs (local dev stack only).
import {
  SUFFIX,
  chicago,
  dateAgo,
  extensionAge21,
  finishedChild,
  get,
  nextMonthFirst,
  noon,
  post,
  tenant,
} from './dev-stack.mjs';
import { IVE_APPROVED, caseNumber, existingIve, fosterCareChain } from './ive-chain.mjs';
/** IVE-FC-79: a youth of 18 removed at 17; IV-E extended to 21; redetermination period 1 open. */
export async function iveFc79() {
  const label = 'IVE-FC-79 youth 18-21 in foster care';
  const familyName = `SYN SCN Ivefcextended${SUFFIX}`;
  const setting = await extensionAge21();
  const found = await finishedChild('SYN SCN Jordan', familyName, IVE_APPROVED);
  if (found) {
    // Increment 191: an existing scenario gets its REFPP finding and the birthday split too.
    const [initial] = await tenant(
      `SELECT id FROM eligibility.ive_determination WHERE child_person_id = $1 AND period_no = 0`,
      [found],
    );
    const refppOn = await refppAndSync(found, initial.id);
    return { setting, refppOn, ...(await existingIve(label, found)) };
  }
  // Born 18 years and 2 months ago: removed 75 days ago at 17 (before the 18th birthday).
  const birth = new Date();
  birth.setUTCFullYear(birth.getUTCFullYear() - 18);
  birth.setUTCMonth(birth.getUTCMonth() - 2);
  const removedOn = dateAgo(75);
  const c = await fosterCareChain({
    familyName,
    childGiven: 'SYN SCN Jordan',
    childBirth: birth.toISOString().slice(0, 10),
    removedOn,
    orderOn: removedOn,
    setting: 'foster-family-non-relative',
    providerName: 'SYN Foster Home Birch',
  });
  const refppOn = await refppAndSync(c.child, c.ive);
  const periods = await tenant(
    `SELECT id, period_no, period_start::text, period_end::text, status FROM eligibility.ive_determination
      WHERE child_person_id = $1 ORDER BY period_no`,
    [c.child],
  );
  const redets = periods.filter((p) => p.period_no > 0);
  const view = redets.length
    ? await get('syn.ivespec', `/eligibility/determinations/${redets.at(-1).id}`)
    : null;
  return {
    label,
    setting,
    child: c.child,
    childBirthDate: birth.toISOString().slice(0, 10),
    caseNumber: await caseNumber(c.caseId),
    caseId: c.caseId,
    removedOn,
    refppOn,
    initial: { id: c.ive, status: c.determination.status, outcome: c.determination.outcome },
    // Increment 191: period 1 ends the day before the 18th birthday; period 2 starts on it.
    redeterminations: redets.length
      ? redets.map((p) => ({
          id: p.id,
          periodNo: p.period_no,
          period: `${p.period_start} to ${p.period_end}`,
          status: p.status,
        }))
      : 'not opened',
    extensionAge: view?.extensionAge,
  };
}

/**
 * Increment 191 (IVE-FC-79): a review hearing held 10 days ago (after the 18th birthday, inside the
 * annual review period) whose order finds reasonable efforts to finalise the permanency plan (REFPP),
 * so the 18–21 condition is the only open point; then the review periods are listed again (the
 * period holding the birthday is split at it). Skipped when the child already has a REFPP order.
 */
async function refppAndSync(child, ive) {
  const [had] = await tenant(
    `SELECT o.ordered_on::text AS ordered_on FROM court.court_order o
       JOIN court.hearing h ON h.id = o.hearing_id
       JOIN court.legal_action l ON l.id = h.legal_action_id
      WHERE l.child_person_id = $1 AND o.reasonable_efforts_permanency`,
    [child],
  );
  if (had) return had.ordered_on;
  const [petition] = await tenant(
    `SELECT id FROM court.legal_action WHERE child_person_id = $1 ORDER BY created_at LIMIT 1`,
    [child],
  );
  const orderOn = dateAgo(10);
  const hearing = (
    await post('syn.caseworker', `/court/petitions/${petition.id}/hearings`, {
      type: 'review',
      scheduledAt: noon(orderOn),
    })
  ).id;
  await post('syn.caseworker', `/court/hearings/${hearing}/outcome`, {
    status: 'held',
    heldAt: noon(orderOn),
  });
  await post('syn.caseworker', `/court/hearings/${hearing}/order`, {
    orderedOn: orderOn,
    type: 'review',
    reasonableEffortsPermanency: true,
    permanencyGoal: 'reunification',
  });
  await post('syn.ivespec', `/eligibility/determinations/${ive}/periods`);
  return orderOn;
}

/** IVE-FC-33: removed in one month, the court finding on the 5th of the next month. */
export async function iveFc33() {
  const label = 'IVE-FC-33 court finding in the month after the removal';
  const familyName = `SYN SCN Ivefclate${SUFFIX}`;
  const found = await finishedChild('SYN SCN Casey', familyName, IVE_APPROVED);
  if (found) return existingIve(label, found);
  // The removal in the month before last (the 20th), the order on the 5th of the following month.
  const twoBack = new Date();
  twoBack.setUTCDate(1);
  twoBack.setUTCMonth(twoBack.getUTCMonth() - 2);
  const removedOn = `${chicago(twoBack).slice(0, 7)}-20`;
  const orderOn = `${nextMonthFirst(removedOn).slice(0, 7)}-05`;
  const c = await fosterCareChain({
    familyName,
    childGiven: 'SYN SCN Casey',
    childBirth: '2018-05-05',
    removedOn,
    orderOn,
    setting: 'foster-family-non-relative',
    providerName: 'SYN Foster Home Birch',
  });
  const d = c.determination;
  return {
    label,
    child: c.child,
    caseNumber: await caseNumber(c.caseId),
    caseId: c.caseId,
    removedOn,
    courtOrderOn: orderOn,
    determination: {
      id: c.ive,
      status: d.status,
      outcome: d.outcome,
      claimableFrom: d.claimMonths?.find((m) => m.claimable)?.month ?? null,
      months: d.claimMonths?.slice(0, 2),
    },
  };
}
