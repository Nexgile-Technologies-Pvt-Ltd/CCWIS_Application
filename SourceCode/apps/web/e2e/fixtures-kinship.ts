import { SERVICE_CASE_OPEN } from './fixtures-casework';

/** A kinship navigation case on the informal program (increment 19), synthetic. */
export const KIN_CASE = {
  ...SERVICE_CASE_OPEN,
  id: '0199c000-0000-7000-8000-0000000000q1',
  caseNumber: 'SVC-26-00011',
  caseLabel: 'Kinship navigation case',
  programArea: 'kinship-navigation',
  subProgramArea: 'informal',
  forms: { candidacy: '', closure: 'casework.closure' },
  tabs: ['contacts', 'plan', 'closure'],
  plan: null,
  planVersions: [],
  timers: [],
};

export const KIN_PROGRAM = {
  programArea: 'kinship-navigation',
  subProgramArea: 'informal',
  codeTable: 'kin-program',
  checklistMessage:
    'A Check mark indicates that the activity has been completed. All unchecked items must be completed for program assignment end date to be saved',
  checks: [
    {
      key: 'required-contact',
      label: 'Attempted or Completed Kinship Navigation Services Contact Note',
      met: false,
      detail: 'Missing',
    },
    {
      key: 'service-logs-ended',
      label: 'All Service Logs for Persons with Kinship Navigation Services Program Assignment are end dated',
      met: true,
      detail: 'All end dated',
    },
  ],
};

/** Any other case: a program without sub-programs to change between. */
export const NO_PROGRAM_CHANGE = {
  programArea: 'in-home-services',
  subProgramArea: 'family-preservation',
  codeTable: '',
  checks: [],
};

export const KIN_CODES: Record<string, { key: string; label: string }[]> = {
  'kin-program': [
    { key: 'formal', label: 'Formal' },
    { key: 'informal', label: 'Informal' },
    { key: 'none', label: 'None' },
  ],
};
