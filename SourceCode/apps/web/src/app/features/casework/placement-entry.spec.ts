import { describe, expect, it } from 'vitest';
import {
  MSG_BEGIN_DATE,
  MSG_LUGGAGE,
  MSG_RETRY,
  type PlacementEntry,
  placementMissing,
  placementProblemLines,
  structureFromProvider,
} from './placement-entry';

const VACANCY =
  'Selected provider "SYN Foster Home Full" doesn\'t have enough vacancy to accommodate the child/children. Please check with the provider resource worker for any additional question';

const complete: PlacementEntry = {
  providerId: 'p1',
  responseAccepted: 'yes',
  declineReason: '',
  responseComments: '',
  structure: 'regular-foster-care',
  startOn: '2026-10-01',
  startTime: '09:30',
  outsideJurisdiction: false,
  location: '',
  jurisdiction: '',
  justification: 'SYN: the closest licensed home to school.',
  luggageHad: 'yes',
  exception: false,
  exceptionReason: '',
};

/** Increment 243 (spec part B, B6 "Add provider form" and "Messages"). */
describe('placement entry rules', () => {
  it('needs nothing more when the form is complete', () => {
    expect(placementMissing(complete)).toEqual([]);
  });

  it('words the begin date and luggage messages as B6 does, in the form order', () => {
    const missing = placementMissing({ ...complete, startOn: '', luggageHad: '' });
    expect(missing.map((m) => m.message)).toEqual([MSG_BEGIN_DATE, MSG_LUGGAGE]);
    expect(MSG_BEGIN_DATE).toBe('Please select Placement Begin Date.');
    expect(MSG_LUGGAGE).toBe('Please select Luggage at the time of Placement');
  });

  it('a decline needs Reason for Decline and Comments, and no placement entry', () => {
    const declined = { ...complete, responseAccepted: 'no' as const, startOn: '', luggageHad: '' as const };
    expect(placementMissing(declined).map((m) => m.field)).toEqual(['decline', 'rc']);
    expect(
      placementMissing({ ...declined, declineReason: 'no-capacity', responseComments: 'SYN: full.' }),
    ).toEqual([]);
  });

  it('the outside-jurisdiction check box needs where and which jurisdiction', () => {
    const outside = { ...complete, outsideJurisdiction: true };
    expect(placementMissing(outside).map((m) => m.field)).toEqual(['location', 'jurisdiction']);
    expect(
      placementMissing({ ...outside, location: 'out-of-state', jurisdiction: 'SYN State' }),
    ).toEqual([]);
  });

  it('shows the server B6 refusal once and as written; a failure is "Something went wrong"', () => {
    const refusal = {
      status: 422,
      message: VACANCY,
      details: [{ field: 'providerId', code: 'NO_CAPACITY', message: VACANCY }],
      reference: 'r',
    };
    expect(placementProblemLines(refusal)).toEqual([VACANCY]);
    expect(placementProblemLines({ ...refusal, status: 500 })).toEqual([MSG_RETRY]);
    expect(placementProblemLines({ ...refusal, status: 0 })).toEqual(['Something went wrong! Please retry']);
  });

  it('pre-fills the first structure the provider offers that the agency lists', () => {
    expect(structureFromProvider(['gone', 'regular-foster-care'], ['regular-foster-care'])).toBe(
      'regular-foster-care',
    );
    expect(structureFromProvider(null, ['regular-foster-care'])).toBe('');
  });
});
