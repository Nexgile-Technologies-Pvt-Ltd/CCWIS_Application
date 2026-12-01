import { describe, expect, it } from 'vitest';
import { unsafeDetail } from './removal-rules.js';
import { addressLine, arrangementContact } from './removal-views.js';

/** Increment 226 (OOH-D-8, 33, 43): the grid's contact columns and the unsafe check's detail. */
describe('removal and placement view helpers', () => {
  it('joins an address in parts, leaving out the empty ones', () => {
    expect(addressLine({ line1: '1 SYN Way', city: 'Synville', state: 'XX', zip: '00001' })).toBe(
      '1 SYN Way, Synville, XX 00001',
    );
    expect(addressLine({ line1: '1 SYN Way', line2: '', state: 'XX' })).toBe('1 SYN Way, XX');
    expect(addressLine({})).toBeNull();
    expect(addressLine(undefined)).toBeNull();
  });

  it('a hospitalization shows the hospital; another arrangement the first caregiver and the home', () => {
    expect(
      arrangementContact({
        hospitalization: {
          hospitalName: 'SYN General Hospital',
          phone: '(555) 010-0100',
          address: '9 SYN Road',
          reason: 'allergic-reaction',
          overstay: 'no',
        },
      }),
    ).toEqual({ name: 'SYN General Hospital', address: '9 SYN Road', phone: '(555) 010-0100' });
    expect(
      arrangementContact({
        caregiver1: 'SYN Rowan Oakridge',
        address: { line1: '2 SYN Lane', state: 'XX', county: 'SYN', zip: '00002', workPhone: '555-0102' },
      }),
    ).toEqual({ name: 'SYN Rowan Oakridge', address: '2 SYN Lane, XX 00002', phone: '555-0102' });
    expect(arrangementContact({})).toEqual({ name: null, address: null, phone: null });
  });

  it('names the source of the unsafe decision', () => {
    expect(unsafeDetail({ source: 'case', decidedOn: '2026-11-01' })).toBe(
      'Unsafe safety assessment on this case, accepted on 2026-11-01',
    );
    expect(unsafeDetail({ source: 'cps', decidedOn: null })).toBe('Unsafe safety decision on the CPS case');
  });
});
