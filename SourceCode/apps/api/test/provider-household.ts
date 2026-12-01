/** A synthetic family-home household as the provider interface sends it (Q38-1; increment 56). */
export function household(secondSex = 'm') {
  return {
    maritalStatus: 'married-couple',
    members: [
      {
        externalId: 'SYN-PM-A',
        caregiverPosition: 1,
        givenName: 'SYN Alder',
        familyName: 'SYN Maple',
        birthDate: '1980-04-04',
        sex: 'f',
        races: ['black', 'white'],
        ethnicity: 'not-hispanic',
        tribalMembership: 'no',
        fromOn: '2015-01-01',
        toOn: null,
      },
      {
        externalId: 'SYN-PM-B',
        caregiverPosition: 2,
        givenName: 'SYN Birch',
        familyName: 'SYN Maple',
        birthDate: '1978-09-09',
        sex: secondSex,
        races: ['white'],
        ethnicity: 'not-hispanic',
        tribalMembership: 'unknown',
        fromOn: '2015-01-01',
        toOn: null,
      },
    ],
  };
}
