/** Increment 104 (CJAMS Contacts sub-tabs): a cut-down meeting form and one recorded meeting. Synthetic. */
export const MEETING_DEFINITION = {
  key: 'contacts.meeting',
  version: 1,
  sections: [
    {
      key: 'meeting',
      label: 'Meeting',
      fields: [
        { key: 'meetingDate', label: 'Date of the meeting', type: 'date', required: true },
        {
          key: 'meetingType',
          label: 'Type of meeting',
          type: 'select',
          codeTable: 'meeting-type',
          required: true,
        },
        {
          key: 'participants',
          label: 'Participants on the case',
          type: 'multiselect',
          codeTable: 'case-persons',
        },
      ],
    },
  ],
};

/** As the API returns a form: its definition and version. */
export const MEETING_FORM = { definition: MEETING_DEFINITION, version: 1 };

export const RECORD_CODES: Record<string, { key: string; label: string }[]> = {
  'meeting-type': [{ key: 'safety-planning', label: 'Safety planning meeting' }],
  'military-branch': [{ key: 'army', label: 'Army' }],
  // Increment 111: organisation unit level names.
  'org-unit-level': [
    { key: 'state', label: 'State' },
    { key: 'region', label: 'Region' },
    { key: 'county', label: 'County' },
    { key: 'office', label: 'Office' },
    { key: 'unit', label: 'Team (unit)' },
  ],
};

export const CASE_RECORDS = [
  {
    id: '0199c000-0000-7000-8000-0000000000m1',
    kind: 'meeting',
    formKey: 'contacts.meeting',
    answers: { meetingDate: '2026-10-16', meetingType: 'safety-planning' },
    completedAt: '2026-10-16T15:00:00Z',
  },
];

/** Increment 105: an earlier report about the same people, which opened a CPS case. */
export const RELATED_CASES = [
  {
    reportId: '0199c000-0000-7000-8000-0000000000r7',
    reportNumber: 'IR-25-00007',
    receivedAt: '2025-03-01T15:00:00Z',
    purpose: 'cps',
    decision: 'screen-in',
    investigationId: '0199c000-0000-7000-8000-0000000000c7',
    serviceCaseId: null,
  },
];

/** Increment 120 (CJAMS ASSIGNMENTS): the supervisor held the case, then the caseworker took it. */
export const CASE_ASSIGNMENTS = [
  {
    id: 'syn-asg-1',
    userId: 'syn-user-0002',
    userName: 'SYN Case Supervisor',
    responsibility: 'primary',
    startedAt: new Date(Date.now() + -6 * 86_400_000).toISOString(),
    endedAt: new Date(Date.now() + -5 * 86_400_000).toISOString(),
    endReason: 'reassigned',
    // Increment 152 (CJAMS ASSIGNMENTS grid).
    assignedByName: 'SYN Intake Supervisor',
    unit: 'SYN Family Team',
    localDepartment: 'SYN County',
  },
  {
    id: 'syn-asg-2',
    userId: 'syn-user-0001',
    userName: 'SYN Case Worker',
    responsibility: 'primary',
    startedAt: new Date(Date.now() + -5 * 86_400_000).toISOString(),
    endedAt: null,
    endReason: null,
    assignedByName: 'SYN Case Supervisor',
    unit: 'SYN Family Team',
    localDepartment: 'SYN County',
  },
];
