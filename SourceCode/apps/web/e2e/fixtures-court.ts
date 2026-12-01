import { PERSONS } from './fixtures-cps-ir';

/** The court record of a case with a child in care (increment 11), synthetic. */
const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

export const courtView = (caseId: string, withData: boolean) => ({
  caseId,
  canRecord: true,
  children: [{ id: PERSONS.child.id, name: 'Avery Testcase' }],
  parents: [{ id: PERSONS.parent.id, name: 'Jordan Testcase' }],
  petitions: withData
    ? [
        {
          id: 'pt1',
          childPersonId: PERSONS.child.id,
          childName: 'Avery Testcase',
          type: 'cina',
          filedOn: iso(-20).slice(0, 10),
          court: 'SYN Juvenile Court',
          docketNumber: 'SYN-JV-26-001',
          status: 'open',
          note: null,
          locked: false,
          // Increment 241: the version to enter the Court Petition ID.
          version: 1,
          hearings: [
            {
              id: 'h1',
              type: 'shelter',
              status: 'held',
              scheduledAt: iso(-20),
              heldAt: iso(-20),
              judge: 'SYN Judge',
              continuanceReason: null,
              note: null,
              order: {
                id: 'o1',
                orderedOn: iso(-20).slice(0, 10),
                type: 'shelter-care',
                contraryToWelfare: true,
                reasonableEffortsPrevent: true,
                reasonableEffortsPermanency: null,
                bestInterest: null,
                permanencyGoal: null,
                qrtpDecision: null,
                noEffortsAcknowledged: false,
                note: null,
              },
            },
            {
              id: 'h2',
              type: 'adjudicatory',
              status: 'scheduled',
              scheduledAt: iso(5),
              heldAt: null,
              judge: null,
              continuanceReason: null,
              note: null,
              order: null,
              // Increment 241 (OOH-12): heard under the child's court case number.
              courtCaseId: 'cc1',
              version: 0,
            },
            // Increment 177: a concluded hearing waiting for its order.
            {
              id: 'h3',
              type: 'review',
              status: 'held',
              scheduledAt: iso(-2),
              heldAt: iso(-2),
              judge: 'SYN Judge',
              continuanceReason: null,
              note: null,
              order: null,
              // Increment 184 (ADP-10): the saved details are shown back on the hearing.
              details: {
                magistrate: 'SYN Magistrate',
                hearingTypes: ['review', 'tpr-guardianship-uncontested'],
                county: 'Demo County',
                state: 'MN',
                noFurtherInvolvement: true,
              },
            },
          ],
        },
      ]
    : [],
  // Increment 241 (OOH-11, OOH-12): court case numbers, the 30-day banner and the help text.
  courtCases: withData
    ? [
        {
          id: 'cc1',
          clientPersonId: PERSONS.child.id,
          clientName: 'Avery Testcase',
          courtCaseNumber: 'SYN-CC-26-001',
          startOn: iso(-20).slice(0, 10),
          endOn: null,
          version: 0,
        },
      ]
    : [],
  hearingAlerts: [],
  petitionHelp:
    'Removed children must have court oversight. After an emergency removal, the court hearing is within 24 hours or the next business day.',
  members: [
    { id: PERSONS.child.id, name: 'Avery Testcase' },
    { id: PERSONS.parent.id, name: 'Jordan Testcase' },
  ],
  custody: withData
    ? [
        {
          id: 'c1',
          // Increment 227: the grid's Case ID, the child id and the version to edit.
          caseNumber: 'SVC-26-00042',
          childPersonId: PERSONS.child.id,
          childName: 'Avery Testcase',
          custodian: 'agency',
          custodianName: null,
          fromOn: iso(-20).slice(0, 10),
          toOn: null,
          custodianPersonId: null,
          custodianPersonName: null,
          details: { reason: 'SYN: shelter care order' },
          version: 2,
        },
      ]
    : [],
  // Increment 267 (D12): who holds each custody value; no custody on another case.
  custodyHolders: {
    agency: { holder: 'agency', nameRequired: false },
    parent: { holder: 'person', nameRequired: false },
    'shelter-care-agency': { holder: 'agency', nameRequired: false },
    'committed-agency': { holder: 'agency', nameRequired: false },
    'custody-guardianship-relative': { holder: 'person', nameRequired: true },
    'final-decree-adoption': { holder: 'person', nameRequired: true },
  },
  custodyElsewhere: [],
  // Increment 227 (OOH-D-12): what the custody form pre-fills from the chosen person.
  custodianPrefill: [
    {
      personId: PERSONS.parent.id,
      address: '7 SYN Lane, SYN Town, MN 55101',
      homePhone: '555-0142',
      workPhone: null,
      relationships: [{ childPersonId: PERSONS.child.id, label: 'Biological mother' }],
    },
  ],
  parentalRights: withData
    ? [
        {
          id: 'r1',
          version: 1,
          childName: 'Avery Testcase',
          parentName: 'Jordan Testcase',
          status: 'terminated',
          effectiveOn: iso(-3).slice(0, 10),
          appealed: false,
          decision: 'granted',
          details: { relationship: 'biological-mother', termination: 'without-contact' },
        },
      ]
    : [],
  removals: [{ id: 'e1', childPersonId: PERSONS.child.id, label: 'Avery Testcase · removal 1' }],
});

export const COURT_CODES: Record<string, { key: string; label: string }[]> = {
  'petition-type': [
    // Increment 241 (OOH-11): Shelter first, the default.
    { key: 'shelter', label: 'Shelter' },
    { key: 'cina', label: 'Dependency petition (child in need of assistance)' },
  ],
  'hearing-type': [
    { key: 'shelter', label: 'Shelter care' },
    { key: 'adjudicatory', label: 'Adjudicatory' },
    { key: 'review', label: 'Review' },
    // Increment 184 (ADP-10, GAP-12).
    { key: 'tpr-guardianship-contested', label: 'TPR/Guardianship - Contested' },
    { key: 'tpr-guardianship-uncontested', label: 'TPR/Guardianship - Uncontested' },
  ],
  // Increment 177: CJAMS lists (synthetic subsets).
  'hearing-outcome': [
    { key: 'review-held', label: 'Review Held' },
    { key: 'tpr-granted', label: 'TPR Granted' },
  ],
  'court-order-language': [
    {
      key: 'contrary-to-welfare',
      label: "Continuation of the child in the child's home is contrary to the child's welfare",
    },
    { key: 'no-efforts-prevent', label: 'Reasonable efforts were not made to prevent removal' },
  ],
  'court-order-checklist': [{ key: 'visitation', label: 'Visitations Court Ordered' }],
  'hcdm-role': [{ key: 'agency', label: 'Agency' }],
  'tpr-relationship': [{ key: 'biological-mother', label: 'Biological Mother' }],
  'tpr-termination': [
    {
      key: 'without-contact',
      label: 'Parental Custodial rights terminated without post adoption contact rights',
    },
  ],
  'tpr-appeal-decision': [{ key: 'affirmed', label: 'Affirmed' }],
  'tpr-method-of-service': [{ key: 'personal', label: 'Personal service' }],
  'order-type': [{ key: 'shelter-care', label: 'Shelter care order' }],
  'permanency-goal': [
    { key: 'reunification', label: 'Reunification' },
    { key: 'adoption', label: 'Adoption' },
  ],
  'permanency-end-reason': [{ key: 'achieved', label: 'Goal achieved' }],
  'qrtp-decision': [{ key: 'approved', label: 'Approved' }],
  'custodian-type': [
    { key: 'agency', label: 'The agency' },
    // Increment 227: a parent as custodian, for the edit.
    { key: 'parent', label: 'A parent' },
    // Increment 241 (OOH-14, OOH-15).
    { key: 'shelter-care-agency', label: 'Shelter care order to agency' },
    { key: 'committed-agency', label: 'Committed to the agency' },
    // Increment 267 (GAP2-33, ADP4-7): custody a person holds, named.
    { key: 'custody-guardianship-relative', label: 'Custody and Guardianship to Relative' },
    { key: 'final-decree-adoption', label: 'Final Decree of Adoption' },
  ],
  'funding-source': [{ key: 'title-iv-e', label: 'Title IV-E (federal share claimable)' }],
  'tpr-status': [{ key: 'terminated', label: 'Terminated by the court' }],
};
