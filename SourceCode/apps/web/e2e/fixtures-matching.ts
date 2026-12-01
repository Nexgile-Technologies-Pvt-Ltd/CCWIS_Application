/** Placement matches for the child in care (increment 23), synthetic. */
export const PLACEMENT_MATCHES = {
  needs: { siblingsTogether: true, school: 'SYN Elementary' },
  matches: [
    {
      providerId: '00000000-0000-7000-8000-0000000000p1',
      name: 'SYN Kinship Home Aspen',
      type: 'kin-home',
      licenceStatus: 'provisional',
      county: null,
      capacity: 2,
      occupied: 1,
      available: 1,
      kin: true,
      eligible: true,
      selectable: true,
      conditions: [],
    },
    {
      providerId: '00000000-0000-7000-8000-0000000000p3',
      name: 'SYN Foster Home Oak',
      type: 'foster-home',
      licenceStatus: 'provisional',
      county: null,
      capacity: 2,
      occupied: 0,
      available: 2,
      kin: false,
      eligible: false,
      selectable: true,
      conditions: [
        {
          condition: 'provisional-non-kin',
          blocks: true,
          exceptionAllowed: true,
          message: 'Provisional licence: relatives only unless the supervisor approves an exception',
        },
      ],
    },
  ],
};

export const PLACEMENT_NEEDS_FORM = {
  definition: {
    key: 'casework.placement-needs',
    version: 1,
    sections: [
      {
        key: 'needs',
        label: 'Placement needs',
        fields: [
          { key: 'siblingsTogether', label: 'Place with brothers and sisters', type: 'checkbox' },
          { key: 'school', label: 'School to keep the child in', type: 'text' },
        ],
      },
    ],
  },
  version: 1,
};
