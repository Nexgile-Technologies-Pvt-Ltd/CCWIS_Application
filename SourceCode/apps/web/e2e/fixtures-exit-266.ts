/**
 * Increment 266 (GAP2-31, GAP4-26, GAP4-27, ADP4-11 to ADP4-13): what
 * `GET casework/placements/:id/exit-options` returns for the mocked placements. Synthetic data only.
 */
const day = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const EXIT_OPTIONS = {
  types: [
    { key: 'change-of-placement', endsRemoval: false, confirm: false, reasons: ['child-needs', 'other'] },
    {
      key: 'change-of-structure',
      endsRemoval: false,
      confirm: false,
      reasons: ['structure-change', 'other'],
    },
    {
      key: 'permanently-leaving',
      endsRemoval: true,
      confirm: true,
      reasons: ['custody-guardianship-relative', 'adoption-non-relative', 'reunification'],
    },
  ],
  today: day(0),
  earliestOn: day(-30),
  agreementStartOn: null as string | null,
  justification: 'SYN: the relative home keeps the child in the home school.',
};

/** The same placement with a subsidy agreement that started three days ago. */
export const EXIT_OPTIONS_WITH_AGREEMENT = { ...EXIT_OPTIONS, agreementStartOn: day(-3) };

/** Matches the exit-options path of any placement. */
export const EXIT_OPTIONS_PATH = /^\/casework\/placements\/[^/]+\/exit-options$/;
