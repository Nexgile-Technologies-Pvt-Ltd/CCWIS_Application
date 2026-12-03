import { emptyDraft, textToRichNote } from '@/core/domain/contact-note-rules';
import {
  addOther,
  dateText,
  forSubmit,
  missingFields,
  newVisitPreset,
  parseDate,
  parseTime,
  personOptions,
  purposeOptions,
  removeOther,
  timeText,
  travelMinutesOf,
  travelParts,
  updateOther,
  zonedIso,
  MAX_OTHER_PERSONS,
} from './form-model';
import { formFieldOf, hoursMinutes, minutesBetween, missingFieldsMessage, requiredFieldLabels } from './labels';

const TZ = 'America/Chicago';
const ALL_REQUIRED = ['purposes', 'type', 'location', 'end-time', 'participants', 'direction', 'outcome', 'subjects', 'notes'];

describe('visit form model', () => {
  it('MOB-VIS-01 starts a CPS note with purpose CPS and "initiated", as the web form does', () => {
    expect(newVisitPreset('cps', { contactPurposes: ['cps', 'safety-check'] })).toEqual({
      purposes: ['cps'],
      direction: 'initiated',
      childSeenAlone: false,
      inResidence: null,
    });
    expect(newVisitPreset('cps', { contactPurposes: ['safety-check'] }).purposes).toEqual([]);
    expect(newVisitPreset('service', { contactPurposes: ['cps', 'caseworker-visit'] })).toEqual({
      purposes: [],
      direction: 'initiated',
      childSeenAlone: false,
      inResidence: false,
    });
  });

  it('MOB-VIS-01 offers only the purposes the case offers, in code-table order', () => {
    const codes = {
      'contact-type': [],
      'contact-purpose': [
        { key: 'case-management', label: 'Case management' },
        { key: 'cps', label: 'CPS' },
        { key: 'adoption-subsidy', label: 'Adoption subsidy' },
      ],
      'contact-location': [],
      'contact-direction': [],
      'contact-source': [],
      roles: [],
    };
    expect(purposeOptions(codes, { contactPurposes: ['cps', 'case-management'] }).map((o) => o.key)).toEqual(['case-management', 'cps']);
    expect(purposeOptions(codes, { contactPurposes: [] })).toHaveLength(3);
  });

  it('MOB-VIS-06 lists the case people with their role labels', () => {
    const people = [
      {
        personId: 'p1',
        roles: ['parent', 'initial-contact-caregiver'],
        person: { id: 'p1', personNumber: 'P-1', givenName: 'Dana', familyName: 'Example', birthDate: null, sex: null, county: null },
      },
      { personId: 'p2', roles: ['unknown-role'], person: null },
    ];
    const roles = [
      { key: 'parent', label: 'Parent' },
      { key: 'initial-contact-caregiver', label: 'Initial contact caregiver' },
    ];
    expect(personOptions({ people }, roles)).toEqual([
      { personId: 'p1', name: 'Dana Example', roles: 'Parent, Initial contact caregiver' },
      { personId: 'p2', name: 'Unknown person', roles: 'unknown-role' },
    ]);
  });

  it('MOB-VIS-06 adds other persons by name and role, up to 20, and drops unnamed ones on submit', () => {
    let d = emptyDraft();
    d = addOther(d);
    d = updateOther(d, 0, { name: '  Pat Neighbor ', role: ' Neighbor ' });
    d = addOther(d);
    expect(d.otherPersons).toHaveLength(2);
    expect(forSubmit(d).otherPersons).toEqual([{ name: 'Pat Neighbor', role: 'Neighbor' }]);
    d = updateOther(d, 1, { name: 'x'.repeat(250) });
    expect(d.otherPersons[1]!.name).toHaveLength(200);
    d = removeOther(d, 1);
    expect(d.otherPersons).toHaveLength(1);
    for (let i = 0; i < 30; i++) d = addOther(d);
    expect(d.otherPersons).toHaveLength(MAX_OTHER_PERSONS);
  });

  it('MOB-VIS-04 reads dates and times typed in the agency zone', () => {
    expect(parseDate('12/03/2026')).toEqual({ year: 2026, month: 12, day: 3 });
    expect(parseDate('2026-12-03')).toEqual({ year: 2026, month: 12, day: 3 });
    expect(parseDate('2/30/2026')).toBeNull();
    expect(parseDate('13/01/2026')).toBeNull();
    expect(parseTime('2:05 PM')).toEqual({ hour: 14, minute: 5 });
    expect(parseTime('12:10 am')).toEqual({ hour: 0, minute: 10 });
    expect(parseTime('12:10 p.m.')).toEqual({ hour: 12, minute: 10 });
    expect(parseTime('14:05')).toEqual({ hour: 14, minute: 5 });
    expect(parseTime('25:00')).toBeNull();
    expect(parseTime('13:00 PM')).toBeNull();
    // Winter: Chicago is UTC-6; summer: UTC-5.
    expect(zonedIso({ year: 2026, month: 12, day: 3 }, { hour: 14, minute: 5 }, TZ)).toBe('2026-12-03T14:05:00-06:00');
    expect(zonedIso({ year: 2026, month: 7, day: 3 }, { hour: 9, minute: 0 }, TZ)).toBe('2026-07-03T09:00:00-05:00');
    expect(dateText('2026-12-03T20:05:00Z', TZ)).toBe('12/03/2026');
    expect(timeText('2026-12-03T20:05:00Z', TZ)).toBe('2:05 PM');
    expect(timeText('2026-12-04T05:30:00Z', TZ)).toBe('11:30 PM');
  });

  it('keeps travel time as whole minutes, 0 to 24 hours', () => {
    expect(travelMinutesOf('1', '15')).toEqual({ ok: true, value: 75 });
    expect(travelMinutesOf('', '')).toEqual({ ok: true, value: null });
    expect(travelMinutesOf('', '40')).toEqual({ ok: true, value: 40 });
    expect(travelMinutesOf('24', '1')).toEqual({ ok: false });
    expect(travelMinutesOf('1.5', '')).toEqual({ ok: false });
    expect(travelParts(75)).toEqual({ hours: '1', minutes: '15' });
    expect(hoursMinutes(75)).toBe('1 Hr(s) 15 Min(s)');
    expect(minutesBetween('2026-12-03T14:00:00-06:00', '2026-12-03T15:00:00-06:00')).toBe(60);
  });

  it('MOB-VIS-02 names the empty required fields in form order, as CCWIS does', () => {
    const d = { ...emptyDraft(), type: 'home-visit', notes: textToRichNote('Seen.') };
    const missing = missingFields(d, ALL_REQUIRED);
    expect(missing).toEqual(['date', 'start', 'purposes', 'location', 'end-time', 'participants', 'direction', 'outcome', 'subjects']);
    expect(missingFieldsMessage(missing)).toBe(
      'Fill in the required fields: Contact purpose, Contact location, Contact date, Start time, End time, Involved persons, Who is the subject of the contact?, Contact was initiated/received, Contact was attempted/completed.',
    );
    expect(missingFields(d, [])).toEqual(['date', 'start']);
    expect(requiredFieldLabels(['type', 'notes'])).toEqual(['Contact date', 'Start time', 'Contact type', 'Notes']);
  });

  it('puts CCWIS error details beside their fields', () => {
    expect(formFieldOf('occurredAt')).toBe('start');
    expect(formFieldOf('endedAt')).toBe('end-time');
    expect(formFieldOf('locationCode')).toBe('location');
    expect(formFieldOf('participantPersonIds')).toBe('participants');
    expect(formFieldOf('narrative')).toBe('notes');
    expect(formFieldOf('If-Match')).toBe('form');
    expect(formFieldOf(undefined)).toBe('form');
  });
});
