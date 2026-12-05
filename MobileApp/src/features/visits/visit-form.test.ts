import { StandInServer } from '../../../test/stand-in-ccwis/src/server';
import { createDevice, sw, type TestDevice } from '../../../test/device';
import * as contacts from '@/core/db/repos/contacts';
import * as outbox from '@/core/db/repos/outbox';
import { VisitForm, ATTENTION_MESSAGES, type VisitFormState } from './visit-form';

const MIN = 60_000;
const HOUR = 60 * MIN;

function caseOf(server: StandInServer, label: string) {
  const c = server.state.cases.find((x) => x.caseLabel === label);
  if (!c) throw new Error(label);
  return c;
}

async function open(dev: TestDevice, id: string): Promise<VisitForm> {
  const f = new VisitForm(dev.ctx, id);
  await f.open();
  return f;
}

/** Fills in every field a CPS visit can have, as a worker would on the phone. */
async function fillCompleteVisit(f: VisitForm, people: string[]): Promise<void> {
  f.startNow();
  f.update({ type: 'home-visit', locationCode: 'family-home', location: '418 Juniper Lane' });
  f.togglePurpose('safety-check', true);
  f.toggleParticipant(people[0]!, true);
  f.toggleSubject(people[0]!, true);
  f.toggleSubject(people[1]!, true);
  f.addOther();
  f.updateOther(0, { name: 'Pat Neighbor', role: 'Neighbor' });
  f.update({ completed: true, childSeenAlone: true });
  f.setTravel('0', '25');
  f.setNotesText('Saw both children at home.\n- Children appeared well\n- Discussed the safety plan');
  f.endNow();
  await f.flushed();
}

describe('visit note form (MOB-VIS-01..07)', () => {
  let server: StandInServer;
  let dev: TestDevice;
  let forms: VisitForm[];

  beforeEach(async () => {
    server = new StandInServer();
    dev = await createDevice(server);
    await dev.engine.syncNow('sign-in');
    forms = [];
  });

  afterEach(() => {
    for (const f of forms) f.dispose();
    dev.engine.stop();
  });

  const newForm = async (label: string) => {
    const c = caseOf(server, label);
    const id = await VisitForm.create(dev.ctx, c.kind, c.id);
    const f = await open(dev, id);
    forms.push(f);
    return { f, c, id, people: c.people.map((p) => p.personId) };
  };

  it('MOB-VIS-01 records every field of the CPS contact note and CCWIS receives them', async () => {
    const { f, c, id, people } = await newForm('Calder family');
    const s0 = f.getState();
    expect(s0.heading).toBe('new');
    expect(s0.editable).toBe(true);
    expect(s0.draft!.purposes).toEqual(['cps']);
    expect(s0.draft!.direction).toBe('initiated');
    expect(s0.codes['contact-type'].map((v) => v.key)).toContain('home-visit');
    expect(s0.required).toEqual(['purposes', 'type', 'location', 'end-time', 'participants', 'direction', 'outcome', 'subjects', 'notes']);

    await fillCompleteVisit(f, people);
    const r = await f.submit();
    expect(r.ok).toBe(true);
    await dev.engine.syncNow('submit');

    const row = server.state.contacts.find((x) => x.id === id)!;
    expect(row).toMatchObject({
      caseId: c.id,
      type: 'home-visit',
      purposes: ['cps', 'safety-check'],
      locationCode: 'family-home',
      location: '418 Juniper Lane',
      direction: 'initiated',
      completed: true,
      childSeenAlone: true,
      travelMinutes: 25,
      participantPersonIds: [people[0]],
      subjectPersonIds: [people[0], people[1]],
      otherPersons: [{ name: 'Pat Neighbor', role: 'Neighbor' }],
    });
    expect(row.narrative).toBe('Saw both children at home.\n- Children appeared well\n- Discussed the safety plan');
    expect(row.notes!.blocks.map((b) => b.type)).toEqual(['p', 'ul']);
    // The screen follows the sync engine's changes by itself.
    await new Promise((r) => setTimeout(r, 20));
    expect(f.getState().record!.state).toBe('synced');
    expect(f.getState().record!.contactNumber).toMatch(/^CN-/);
  });

  it('MOB-VIS-01 records an attempted visit on a service case, with "where the child lives"', async () => {
    const { f, id, people } = await newForm('Haddad family');
    f.startNow();
    f.update({ type: 'home-visit', locationCode: 'child-residence', completed: false, inResidence: true });
    f.togglePurpose('caseworker-visit', true);
    f.toggleParticipant(people[1]!, true);
    f.toggleSubject(people[0]!, true);
    f.setNotesText('Nobody answered the door.');
    f.endNow();
    expect((await f.submit()).ok).toBe(true);
    await dev.engine.syncNow('submit');
    const row = server.state.contacts.find((x) => x.id === id)!;
    expect(row.completed).toBe(false);
    expect(row.inResidence).toBe(true);
    expect(row.source).toBe('service-case');
  });

  it('MOB-VIS-02 refuses an incomplete note offline with the server messages beside each field', async () => {
    await sw(server, '/switches', { offline: true });
    const { f, id } = await newForm('Calder family');
    f.update({ type: 'home-visit' });
    const r = await f.submit();
    expect(r.ok).toBe(false);
    const s = f.getState();
    expect(s.problems[0]).toBe(
      'Fill in the required fields: Contact location, Contact date, Start time, End time, Involved persons, Who is the subject of the contact?, Contact was attempted/completed, Notes.',
    );
    expect(s.errors.location).toEqual(['Choose the contact location.']);
    expect(s.errors['end-time']).toEqual(['Enter the end time.']);
    expect(s.errors.participants).toEqual(['Choose the involved persons.']);
    expect(s.errors.outcome).toEqual(['Say whether the contact was attempted or completed.']);
    expect(s.errors.notes).toEqual(['Write the notes.']);
    expect(s.errors.start).toEqual(['Enter the start time.']);
    expect(s.editable).toBe(true);
    expect(await outbox.listForRecord(dev.db, id)).toHaveLength(0);
  });

  it('MOB-VIS-03 writes every change at once, so a crash loses nothing', async () => {
    const { f, id, people } = await newForm('Brandt family');
    f.update({ type: 'face-to-face' });
    f.toggleParticipant(people[0]!, true);
    // Typing fast: every keystroke is a change; the last one always reaches the store.
    for (const text of ['S', 'Sa', 'Saw', 'Saw E', 'Saw Eli at school.']) f.setNotesText(text);
    await f.flushed();
    const stored = (await contacts.getContact(dev.db, id))!;
    expect(stored.draft!.type).toBe('face-to-face');
    expect(stored.draft!.participantPersonIds).toEqual([people[0]]);
    expect(stored.draft!.notes).toEqual({ blocks: [{ type: 'p', lines: [[{ text: 'Saw Eli at school.' }]] }] });

    // The app is killed and opened again: the note comes back as it was.
    f.dispose();
    const again = await open(dev, id);
    forms.push(again);
    expect(again.getState().draft!.type).toBe('face-to-face');
    expect(again.getState().inputs.notes).toBe('Saw Eli at school.');
  });

  it('MOB-VIS-04 stamps Start and End with server-corrected time and lets the worker correct them', async () => {
    const skewed = await createDevice(server, { deviceSkewMs: 2 * HOUR });
    await skewed.engine.syncNow('sign-in');
    const c = caseOf(server, 'Calder family');
    const id = await VisitForm.create(skewed.ctx, c.kind, c.id);
    const f = new VisitForm(skewed.ctx, id);
    await f.open();
    forms.push(f);
    f.startNow();
    const started = Date.parse(f.getState().draft!.occurredAt!);
    expect(Math.abs(started - Date.now())).toBeLessThan(2 * MIN);
    expect(f.getState().draft!.occurredAt).toMatch(/:00-0[56]:00$/);
    expect(f.getState().inputs.start).toMatch(/^\d{1,2}:\d{2} [AP]M$/);

    // The worker corrects the date and times.
    f.setDate('11/30/2026');
    f.setStartTime('9:15 AM');
    f.setEndTime('10:05 AM');
    expect(f.getState().draft!.occurredAt).toBe('2026-11-30T09:15:00-06:00');
    expect(f.getState().draft!.endedAt).toBe('2026-11-30T10:05:00-06:00');
    f.setEndTime('10:5');
    expect(f.getState().inputErrors['end-time']).toEqual(['Enter a time like 2:30 PM.']);
    expect(f.getState().draft!.endedAt).toBe('2026-11-30T10:05:00-06:00');
    f.setEndTime('10:45 AM');
    expect(f.getState().inputErrors['end-time']).toBeUndefined();
    await f.flushed();
    expect((await contacts.getContact(skewed.db, id))!.draft!.endedAt).toBe('2026-11-30T10:45:00-06:00');
    skewed.engine.stop();
  });

  it('MOB-VIS-04 refuses a start time in the future, as CCWIS does', async () => {
    const { f, people } = await newForm('Okafor family');
    const tomorrow = new Date(Date.now() + 26 * HOUR);
    const mm = String(tomorrow.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(tomorrow.getUTCDate()).padStart(2, '0');
    f.setDate(`${mm}/${dd}/${tomorrow.getUTCFullYear()}`);
    f.setStartTime('11:00 PM');
    f.update({ type: 'home-visit', locationCode: 'placement', completed: true });
    f.togglePurpose('caseworker-visit', true);
    f.toggleParticipant(people[0]!, true);
    f.toggleSubject(people[0]!, true);
    f.setNotesText('Planned visit.');
    const r = await f.submit();
    expect(r.ok).toBe(false);
    expect(f.getState().errors.start).toContain('A contact cannot be recorded before it happens.');
  });

  it('MOB-VIS-04 rejects a picker selection that puts the end before the start', async () => {
    const { f, id } = await newForm('Calder family');
    const start = Date.parse('2026-12-03T14:00:00-06:00');
    const beforeStart = 'The end time cannot be before the start time.';
    f.setStart(start);
    f.setEnd(start - 10 * MIN);
    expect(f.getState().inputErrors['end-time']).toEqual([beforeStart]);
    await f.flushed();
    expect((await contacts.getContact(dev.db, id))!.draft!.endedAt).toBeNull();

    f.setEnd(start + 10 * MIN);
    expect(f.getState().inputErrors['end-time']).toBeUndefined();
    f.setEnd(start - 10 * MIN);
    f.setStart(start + 15 * MIN);
    expect(f.getState().inputErrors.start).toEqual([beforeStart]);
    await f.flushed();
    const saved = (await contacts.getContact(dev.db, id))!.draft!;
    expect(Date.parse(saved.occurredAt!)).toBe(start);
    expect(Date.parse(saved.endedAt!)).toBe(start + 10 * MIN);

    const nextDay = start + 12 * HOUR;
    f.setEnd(nextDay);
    expect(f.getState().inputErrors.start).toBeUndefined();
    expect(f.getState().inputErrors['end-time']).toBeUndefined();
    await f.flushed();
    expect(Date.parse((await contacts.getContact(dev.db, id))!.draft!.endedAt!)).toBe(nextDay);
  });

  it('MOB-VIS-06 picks people only from the case members', async () => {
    const { f, people } = await newForm('Calder family');
    const stranger = caseOf(server, 'Okafor family').people[0]!.personId;
    f.toggleParticipant(stranger, true);
    f.toggleSubject(stranger, true);
    f.toggleParticipant(people[2]!, true);
    expect(f.getState().draft!.participantPersonIds).toEqual([people[2]]);
    expect(f.getState().draft!.subjectPersonIds).toEqual([]);
  });

  it('MOB-VIS-05 still saves words dictated as the screen closes', async () => {
    const { f, id } = await newForm('Calder family');
    f.setNotesText('Visit ended.');
    f.dispose();
    f.appendToNotes('Family will call back');
    await f.flushed();
    expect((await contacts.getContact(dev.db, id))!.draft!.notes).toEqual({
      blocks: [{ type: 'p', lines: [[{ text: 'Visit ended. Family will call back' }]] }],
    });
  });

  it('MOB-VIS-05 adds dictated phrases to the notes with a space', async () => {
    const { f } = await newForm('Calder family');
    f.setNotesText('Arrived at the home.');
    f.appendToNotes('Mother answered the door');
    f.appendToNotes('  ');
    expect(f.getState().inputs.notes).toBe('Arrived at the home. Mother answered the door');
    f.setNotesText('Line one\n');
    f.appendToNotes('line two');
    expect(f.getState().inputs.notes).toBe('Line one\nline two');
  });

  it('MOB-VIS-07 makes a submitted note read-only, then allows a correction inside the edit window', async () => {
    const { f, id, people } = await newForm('Calder family');
    await fillCompleteVisit(f, people);
    await sw(server, '/switches', { offline: true });
    expect((await f.submit()).ok).toBe(true);
    let s: VisitFormState = f.getState();
    expect(s.editable).toBe(false);
    expect(s.heading).toBe('view');
    expect(s.record!.state).toBe('queued');
    f.update({ type: 'phone' });
    expect(f.getState().draft!.type).toBe('home-visit');
    // Not in CCWIS yet: nothing to correct, and the note stays reviewable.
    expect(s.correction).toBe('none');

    await sw(server, '/switches', { offline: false });
    await dev.engine.syncNow('network');
    await f.refresh();
    s = f.getState();
    expect(s.record!.state).toBe('synced');
    expect(s.correction).toBe('correction');
    expect(s.editableUntil).toMatch(/\d{4}/);
    expect(s.server!.author.name).toBeTruthy();

    await f.beginCorrection();
    expect(f.getState().editable).toBe(true);
    expect(f.getState().heading).toBe('edit');
    f.setTravel('0', '40');
    expect((await f.submit()).ok).toBe(true);
    const [first, second] = await outbox.listForRecord(dev.db, id);
    expect(first!.type).toBe('contact.record');
    expect(second!.type).toBe('contact.update');
    expect(second!.baseVersion).toBe(0);
    await dev.engine.syncNow('submit');
    expect(server.state.contacts.find((x) => x.id === id)!.travelMinutes).toBe(40);
  });

  it('MOB-VIS-07 turns a correction after 24 hours into an addendum', async () => {
    const { f, id, people } = await newForm('Calder family');
    await fillCompleteVisit(f, people);
    await f.submit();
    await dev.engine.syncNow('submit');
    // 25 hours pass in CCWIS (the window starts when CCWIS saved the note, D5).
    const row = server.state.contacts.find((x) => x.id === id)!;
    const past = new Date(Date.now() - 25 * HOUR).toISOString();
    Object.assign(row, { createdAt: past, editableUntil: new Date(Date.now() - HOUR).toISOString(), version: row.version + 1 });
    caseOf(server, 'Calder family').version += 1;
    await dev.engine.syncNow('manual');
    await f.refresh();
    expect(f.getState().correction).toBe('addendum');
    await expect(f.beginCorrection()).rejects.toThrow('EDIT_WINDOW_CLOSED');
    expect((await f.addAddendum('Addendum: the father arrived after the visit.')).ok).toBe(true);
    await dev.engine.syncNow('submit');
    const addenda = server.state.contacts.filter((x) => x.addendumOf === id);
    expect(addenda.map((a) => a.narrative)).toEqual(['Addendum: the father arrived after the visit.']);
    await f.refresh();
    expect(f.getState().server!.addenda.map((a) => a.narrative)).toEqual(['Addendum: the father arrived after the visit.']);
  });

  it('keeps a note whose case was reassigned read-only with the specification message', async () => {
    const { f, c, people } = await newForm('Brandt family');
    await fillCompleteVisit(f, people);
    await f.submit();
    await sw(server, `/cases/cps/${c.id}/reassign`, { to: 'worker2' });
    await dev.engine.syncNow('submit');
    await f.refresh();
    const s = f.getState();
    expect(s.record!.state).toBe('attention');
    expect(s.attention).toBe('access-lost');
    expect(s.editable).toBe(false);
    expect(ATTENTION_MESSAGES['access-lost']).toBe('You can no longer work on this case. Your supervisor has your note.');
  });

  it('shows a refusal from CCWIS beside the field and lets the worker fix and resend it', async () => {
    const { f, id, people } = await newForm('Calder family');
    await fillCompleteVisit(f, people);
    await sw(server, '/switches', { refuseNextNote: true });
    await f.submit();
    await dev.engine.syncNow('submit');
    await f.refresh();
    let s = f.getState();
    expect(s.attention).toBe('fix');
    expect(s.editable).toBe(true);
    expect(s.errors.notes).toEqual(['Write the notes.']);
    f.setNotesText('Corrected notes.');
    expect((await f.submit()).ok).toBe(true);
    await dev.engine.syncNow('submit');
    await f.refresh();
    s = f.getState();
    expect(s.record!.state).toBe('synced');
    expect((await outbox.listForRecord(dev.db, id)).map((i) => i.state)).toEqual(['superseded', 'applied']);
  });

  it('deletes a draft that was never submitted', async () => {
    const { f, id } = await newForm('Calder family');
    f.update({ type: 'phone' });
    await f.discard();
    expect(await contacts.getContact(dev.db, id)).toBeNull();
  });
});
