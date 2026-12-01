import { PERSONS } from './fixtures-cps-ir';

/** Contacts on a service case with a child in care (increment 18; increment 150 notes grid), synthetic. */
const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
const plus = (at: string, minutes: number) => new Date(Date.parse(at) + minutes * 60_000).toISOString();
const AUTHOR = { name: 'SYN Worker Cedar', unit: 'SYN Team 6', roles: ['Caseworker'] };

export const CONTACT_SETTINGS = {
  required: [
    'purposes',
    'type',
    'location',
    'end-time',
    'participants',
    'direction',
    'outcome',
    'subjects',
    'notes',
  ],
  autosaveSeconds: 30,
  pageSize: 10,
};

export const CONTACTS_IN_CARE = {
  contacts: [
    {
      id: '0199c000-0000-7000-8000-0000000000k1',
      contactId: 'CN-26-00002',
      type: 'face-to-face',
      purpose: 'caseworker-visit',
      purposes: ['caseworker-visit'],
      occurredAt: iso(-1),
      endedAt: plus(iso(-1), 60),
      locationCode: 'family-home',
      direction: 'initiated',
      completed: true,
      travelMinutes: 40,
      subjectPersonIds: [PERSONS.child.id],
      location: 'SYN Kinship Home Aspen',
      participantPersonIds: [PERSONS.child.id],
      otherPersons: [],
      childSeenAlone: true,
      inResidence: true,
      narrative: 'SYN: the child showed their room and talked about school.',
      notes: null,
      source: 'service-case',
      pinned: false,
      createdAt: iso(-1),
      createdBy: 'syn-user-0001',
      updatedAt: iso(-1),
      version: 0,
      author: AUTHOR,
      editable: true,
      addenda: [],
    },
    {
      id: '0199c000-0000-7000-8000-0000000000k2',
      contactId: 'K2000002',
      type: 'phone',
      purpose: 'case-management',
      purposes: ['case-management'],
      occurredAt: iso(-12),
      endedAt: null,
      locationCode: null,
      direction: 'received',
      completed: true,
      travelMinutes: null,
      subjectPersonIds: [],
      location: null,
      participantPersonIds: [PERSONS.parent.id],
      otherPersons: [{ name: 'SYN Therapist Oak', role: 'Provider' }],
      childSeenAlone: false,
      inResidence: false,
      narrative: 'SYN: arranged the next parent and child visit.',
      notes: null,
      source: 'service-case',
      pinned: false,
      createdAt: iso(-12),
      createdBy: 'syn-user-0001',
      updatedAt: iso(-11),
      version: 0,
      author: AUTHOR,
      editable: false,
      addenda: [
        {
          id: '0199c000-0000-7000-8000-0000000000k3',
          narrative: 'SYN addendum: the visit moved to Thursday.',
          createdAt: iso(-11),
          createdBy: 'syn-user-0001',
          authorName: AUTHOR.name,
        },
      ],
    },
  ],
  visits: [
    {
      personId: PERSONS.child.id,
      month: new Date().toISOString().slice(0, 7),
      visitedThisMonth: true,
      inResidenceThisMonth: true,
      lastVisitAt: iso(-1),
    },
  ],
  settings: CONTACT_SETTINGS,
};

/** Increment 150: the CPS case's notes (CJAMS notes grid), served with the case. */
export const CPS_NOTES = [
  {
    id: 'ct-1',
    contactId: 'CN-26-00001',
    type: 'home-visit',
    purposes: ['cps'],
    occurredAt: iso(-6),
    endedAt: plus(iso(-6), 60),
    location: null,
    locationCode: 'child-residence',
    direction: 'initiated',
    completed: true,
    travelMinutes: 25,
    participantPersonIds: [PERSONS.child.id],
    subjectPersonIds: [PERSONS.child.id, PERSONS.parent.id],
    otherPersons: [{ name: 'SYN Neighbour Birch', role: 'Neighbour' }],
    childSeenAlone: true,
    narrative: 'SYN home visit\nSYN: the child was well.',
    notes: {
      blocks: [
        { type: 'h', lines: [[{ text: 'SYN home visit' }]] },
        { type: 'p', lines: [[{ text: 'SYN: ', b: true }, { text: 'the child was well.' }]] },
      ],
    },
    source: 'cps',
    pinned: true,
    createdAt: iso(-6),
    createdBy: 'syn-user-0001',
    updatedAt: iso(-6),
    version: 1,
    author: AUTHOR,
    editable: true,
    addenda: [],
  },
];

export const CONTACTS_EMPTY = { contacts: [], visits: [], settings: CONTACT_SETTINGS };

/** Increment 150: the contact note history (CJAMS History icon). */
export const CONTACT_HISTORY = [
  { event: 'created', at: iso(-6), by: 'SYN Worker Cedar', fields: [] },
  { event: 'changed', at: iso(-6), by: 'SYN Worker Cedar', fields: ['Notes', 'Travel duration'] },
  { event: 'pinned', at: iso(-5), by: 'SYN Worker Cedar', fields: [] },
];

export const CONTACT_CODES: Record<string, { key: string; label: string }[]> = {
  'contact-purpose': [
    { key: 'case-management', label: 'Case management' },
    { key: 'caseworker-visit', label: 'Caseworker visit with the child' },
    { key: 'cps', label: 'CPS' },
    { key: 'assessment', label: 'Assessment' },
    { key: 'case-closure', label: 'Case closure' },
  ],
  'contact-location': [
    { key: 'child-residence', label: 'Child residence' },
    { key: 'family-home', label: 'Family home' },
    { key: 'incident-location', label: 'Incident location' },
    { key: 'provider-location', label: "Provider's location" },
  ],
  'contact-direction': [
    { key: 'initiated', label: 'Initiated' },
    { key: 'received', label: 'Received' },
  ],
  'contact-source': [
    { key: 'cps', label: 'CPS' },
    { key: 'service-case', label: 'Service case' },
  ],
};
