import '../screens/mocks';
import { StyleSheet } from 'react-native';
import { router } from 'expo-router';
import { act, fireEvent, screen, waitFor, within } from 'expo-router/testing-library';
import { StandInServer } from '../stand-in-ccwis/src/server';
import { defaultReferenceData } from '../stand-in-ccwis/src/codes';
import * as attachments from '../../src/core/db/repos/attachments';
import * as contacts from '../../src/core/db/repos/contacts';
import { APPROVAL_MESSAGES } from '../../src/features/forms/approvals/service';
import * as forms from '../../src/features/forms/assessments/service';
import * as media from '../../src/features/media/api';
import { boundMedia } from '../../src/features/media/context';
import { DEVICE_NOT_ALLOWED } from '../../src/runtime/session';
import { featureUnsent, fileStep, onFeaturesLocked, onFeaturesPulled, onFeaturesUnlocked } from '../../src/features/registry';
import * as visits from '../../src/services/contacts';
import { ORIGIN } from '../device';
import { phone } from '../phone';
import { holder, openApp, settle, size } from '../screens/harness';
import { appearancePreference } from '../../src/ui/appearance';
import { darkColors, lightColors } from '../../src/ui/tokens';
import { caseOnDevice, recordVisit } from './flows';

/**
 * Worker journeys through the real screens (src/app) against the stand-in CCWIS: the phone is wired
 * like src/runtime/app-session.ts (feature hooks, file step) and the tests press what a worker presses.
 * The router test harness runs fake timers, so the server runs in-process here; the HTTP tier is in
 * session/sync/features.e2e.test.ts.
 */
jest.setTimeout(60_000);
beforeEach(() => size(390, 844));

const PIN = '284913';

const label = (table: string, key: string) => defaultReferenceData().find((t) => t.key === table)!.values.find((v) => v.key === key)!.label;

function newPhone(name = 'worker1', server = new StandInServer()) {
  const p = phone(
    server,
    { name },
    {
      fileStep,
      extraUnsent: featureUnsent,
      onPulled: onFeaturesPulled,
      onUnlocked: (s) => onFeaturesUnlocked(s),
      onLocked: () => onFeaturesLocked(),
    },
  );
  return { server, p };
}

async function signedInAs(name = 'worker1', server = new StandInServer()) {
  const r = newPhone(name, server);
  holder.current = r.p;
  await r.p.session.start();
  await r.p.session.signIn();
  await r.p.session.setPin(PIN, false);
  await r.p.session.backgroundEngine()!.syncNow('manual');
  return { ...r, s: r.p.session.session()! };
}

async function admin(server: StandInServer, path: string, body: object) {
  const res = await server.fetch(`${ORIGIN}/__stand-in${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  expect(res.status).toBe(200);
}

type SessionState = ReturnType<ReturnType<typeof phone>['session']['getState']>;

/**
 * Waits until the session state meets `pred`. The PIN's key derivation (scrypt) runs on Node's thread
 * pool in real time, which the router harness's fake timers do not drive, so the tests wait for it here.
 */
async function reach(p: ReturnType<typeof phone>, pred: (st: SessionState) => boolean) {
  const reached = new Promise<void>((resolve) => {
    let off: (() => void) | null = null;
    let done = false;
    off = p.session.subscribe((st) => {
      if (done || !pred(st)) return;
      done = true;
      off?.();
      resolve();
    });
    if (done) off();
  });
  await act(async () => {
    await reached;
  });
  await settle(500);
}

async function enterPin(pin: string) {
  for (const d of pin) await fireEvent.press(screen.getByLabelText(d));
  await settle();
}

async function go(url: string) {
  await act(async () => {
    router.push(url as never);
  });
  await settle();
}

/** Runs a sync the way the OS background task or a trigger would, while the screens are mounted. */
async function syncInBackground(s: { engine: { syncNow(t: 'manual'): Promise<unknown> } }) {
  await act(async () => {
    await s.engine.syncNow('manual');
  });
  await settle();
}

async function pressSyncNow() {
  await fireEvent.press(screen.getByLabelText('Sync now'));
  await settle(500);
}

describe('first use (MOB-AUTH-01, -02)', () => {
  it('signs in, refuses a simple PIN and a mismatched one, then lands on My Day with the briefcase', async () => {
    const { server, p } = newPhone();
    holder.current = p;
    const r = await openApp('/sign-in');
    await waitFor(() => expect(p.session.getState().phase).toBe('signed-out'));
    await fireEvent.press(screen.getByText('Sign in'));
    expect(await screen.findByText('Choose an app PIN')).toBeTruthy();

    await enterPin('111111');
    expect(await screen.findByText('Choose 6 digits that are not all the same or in a simple sequence.')).toBeTruthy();
    await enterPin(PIN);
    expect(await screen.findByText('Enter the PIN again')).toBeTruthy();
    await enterPin('284914');
    expect(await screen.findByText('The PINs did not match. Choose your PIN again.')).toBeTruthy();
    expect(screen.getByText('Choose an app PIN')).toBeTruthy();
    await enterPin(PIN);
    await enterPin(PIN);
    await reach(p, (st) => st.phase === 'unlocked');
    expect((await screen.findAllByText('My Day')).length).toBeGreaterThan(0);
    expect((await screen.findAllByText('Calder family')).length).toBeGreaterThan(0);
    expect(r.getPathname()).toBe('/');
    // CCWIS registered this device for the worker.
    const deviceId = p.session.session()!.ctx.deviceId;
    expect(server.state.devices[deviceId]).toMatchObject({ status: 'active' });
  });
});

describe('visit note from the Cases tab to CCWIS (MOB-CASE-01, MOB-VIS-01, MOB-SYNC-01..03)', () => {
  it('records a visit on a case, waits offline, then Sync now sends it and shows its CCWIS ID', async () => {
    const { server } = await signedInAs();
    const r = await openApp('/cases');
    const rows = await screen.findAllByLabelText(/^CPS-.*Calder family/);
    await fireEvent.press(rows[0]!);
    await settle();
    await fireEvent.press(await screen.findByLabelText('Record a visit'));
    await settle(500);
    expect(r.getPathname()).toMatch(/^\/visits\//);
    const id = r.getPathname().split('/').pop()!;

    await fireEvent.press(await screen.findByLabelText('Start visit'));
    const choose = async (field: string, option: string) => {
      await fireEvent.press(screen.getByLabelText(`Choose ${field.toLowerCase()}`));
      await fireEvent.press(within(screen.getByLabelText(field)).getByLabelText(option));
    };
    await choose('Contact type', label('contact-type', 'home-visit'));
    await choose('Contact location', label('contact-location', 'family-home'));
    await fireEvent.press(within(screen.getByTestId('visit-participants')).getAllByRole('checkbox')[0]!);
    await fireEvent.press(within(screen.getByTestId('visit-subjects')).getAllByRole('checkbox')[0]!);
    await fireEvent.press(screen.getByLabelText('Completed'));
    await fireEvent.changeText(screen.getByLabelText('Notes'), 'Saw the child at home.');
    await fireEvent.press(screen.getByLabelText('End visit'));

    // CCWIS is down: the note is submitted on the device and waits.
    server.state.switches.offline = true;
    await fireEvent.press(screen.getByLabelText('Submit'));
    expect(await screen.findByText('Submitted. It will send when CCWIS is reachable.')).toBeTruthy();

    await go('/sync');
    await pressSyncNow();
    expect(await screen.findByText('Saved on this device. It will send when CCWIS is reachable.')).toBeTruthy();
    expect(screen.getByText('Waiting to send (1)')).toBeTruthy();
    expect(server.state.contacts.find((x) => x.id === id)).toBeUndefined();

    server.state.switches.offline = false;
    await pressSyncNow();
    await waitFor(() => expect(screen.getByText('Waiting to send (0)')).toBeTruthy());
    const sent = server.state.contacts.find((x) => x.id === id)!;
    expect(sent).toBeTruthy();
    expect(screen.getByText('Everything has been sent.')).toBeTruthy();
    expect(await screen.findByText(new RegExp(`CCWIS ID ${sent.contactNumber}`))).toBeTruthy();
    expect((await contacts.getContact(holder.current!.session.session()!.db, id))!.state).toBe('synced');
  });
});

describe('the sync center (MOB-SYNC-04, -05)', () => {
  it('shows a refused note under Needs attention with CCWIS’s reason; Open leads to the note, and the fix sends', async () => {
    const { server, s } = await signedInAs();
    const { id } = await recordVisit(s, 'cps', 'Calder');
    server.state.switches.refuseNextNote = true;
    const r = await openApp('/sync');
    await pressSyncNow();
    expect(await screen.findByText('Needs attention (1)')).toBeTruthy();
    expect(screen.getByText('Fill in the required fields of the note. Open it to fix it and send again.')).toBeTruthy();
    expect(screen.getByText(/Write the notes\./)).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Open'));
    await settle(500);
    expect(r.getPathname()).toBe(`/visits/${id}`);
    await fireEvent.changeText(await screen.findByLabelText('Notes'), 'Saw the child at home. Fixed after CCWIS refused it.');
    await fireEvent.press(screen.getByLabelText('Submit'));
    expect(await screen.findByText('Submitted. It will send when CCWIS is reachable.')).toBeTruthy();

    await go('/sync');
    await pressSyncNow();
    await waitFor(() => expect(screen.getByText('Needs attention (0)')).toBeTruthy());
    expect(server.state.contacts.find((x) => x.id === id)).toBeTruthy();
    expect((await contacts.getContact(s.db, id))!.state).toBe('synced');
  });

  it('a field changed both in CCWIS and on the device: Choose a version, keep the device value, and send', async () => {
    const { server, s } = await signedInAs();
    const { id } = await recordVisit(s, 'cps', 'Calder');
    await s.engine.syncNow('submit');
    const locations = defaultReferenceData().find((t) => t.key === 'contact-location')!.values.filter((v) => v.key !== 'family-home');
    const theirs = locations[0]!;
    const mine = locations[1]!;
    await admin(server, `/contacts/${id}/edit`, { locationCode: theirs.key });
    await visits.beginCorrection(s.ctx, id);
    const draft = (await contacts.getContact(s.db, id))!.draft!;
    await visits.saveDraft(s.ctx, id, { ...draft, locationCode: mine.key });
    expect((await visits.submitVisit(s.ctx, id)).ok).toBe(true);
    await s.engine.syncNow('submit');

    const r = await openApp('/sync');
    expect(await screen.findByText('Needs attention (1)')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Choose a version'));
    await settle(500);
    expect(r.getPathname()).toMatch(/^\/sync\/conflict\//);
    expect(await screen.findByText('Someone changed this note in CCWIS')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(`In CCWIS: ${theirs.label}`));
    await fireEvent.press(screen.getByLabelText(`On this device (yours): ${mine.label}`));
    await fireEvent.press(screen.getByLabelText('Keep my choices and send'));
    await settle(500);

    await go('/sync');
    await pressSyncNow();
    await waitFor(() => expect(screen.getByText('Needs attention (0)')).toBeTruthy());
    expect(server.state.contacts.find((x) => x.id === id)!.locationCode).toBe(mine.key);
    expect((await contacts.getContact(s.db, id))!.state).toBe('synced');
  });

  it('opens a conflicted assessment and its version choices from Sync', async () => {
    const { server, s } = await signedInAs();
    const c = await caseOnDevice(s, 'cps', 'Calder');
    const [draft] = await forms.listCaseAssessments(s.ctx, 'cps', c.id);
    const { record } = await forms.openAssessment(s.ctx, 'cps', c.id, draft!.id);
    await admin(server, `/forms/assessments/${record.id}/edit`, { answers: { threatNotes: 'Changed in CCWIS.' } });
    await forms.saveAnswers(s.ctx, record.id, { ...record.answers, threatNotes: 'Changed on the device.' });
    expect((await forms.saveDraftToCcwis(s.ctx, record.id)).ok).toBe(true);
    await s.engine.syncNow('submit');

    const r = await openApp('/sync');
    expect(await screen.findByText('Needs attention (1)')).toBeTruthy();
    const path = `/forms/assessments/${record.id}`;
    await fireEvent.press(screen.getByRole('button', { name: 'Open' }));
    await settle();
    expect(r.getPathname()).toBe(path);

    await act(async () => router.back());
    await settle();
    await fireEvent.press(await screen.findByRole('button', { name: 'Choose a version' }));
    await settle();
    expect(r.getPathname()).toBe(path);
    expect(await screen.findByRole('button', { name: 'Keep my changes' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Take CCWIS’s copy' })).toBeTruthy();
  });

  it('low-bandwidth mode holds a photo, and "Send held files now" uploads it (MOB-SYNC-06, MOB-ATT-08)', async () => {
    const { server, s } = await signedInAs();
    const c = await caseOnDevice(s, 'service', 'Okafor');
    await openApp('/sync');
    await fireEvent(screen.getByLabelText('Low-bandwidth mode'), 'valueChange', true);
    await settle();
    expect(s.engine.getStatus().lowBandwidth).toBe(true);
    const bytes = new Uint8Array(30_000).map((_, i) => (i * 13) & 255);
    const { attachmentId } = await media.storeFile(boundMedia()!, {
      caseRef: { kind: 'service', id: c.id },
      owner: media.caseOwner(c.id),
      kind: 'photo',
      category: 'case-records',
      title: 'Bedroom',
      fileName: 'IMG_0100.jpg',
      contentType: 'image/jpeg',
      bytes,
      preview: bytes.slice(0, 256),
      facts: { width: 1200, height: 900 },
    });
    await pressSyncNow();
    const held = await screen.findByLabelText(/^Send \d+ held files? now$/);
    expect((await attachments.getAttachment(s.db, attachmentId))!.state).not.toBe('complete');
    await fireEvent.press(held);
    await settle();
    await pressSyncNow();
    await waitFor(async () => expect((await attachments.getAttachment(s.db, attachmentId))!.state).toBe('complete'));
    expect(server.state.documents[attachmentId]).toBeTruthy();
    expect(screen.queryByLabelText(/^Send \d+ held files? now$/)).toBeNull();
  });
});

describe('search and the briefcase (MOB-CASE-03, MOB-BRF-02)', () => {
  it('searches the device offline and CCWIS online, adds a case, and still lets the worker sign out', async () => {
    const { server, s } = await signedInAs('supervisor1');
    const r = await openApp('/search');
    server.state.switches.offline = true;
    await syncInBackground(s);
    await fireEvent.changeText(screen.getByLabelText('Name or case number'), 'Lindqvist');
    await settle();
    expect(await screen.findByText('On this device (0)')).toBeTruthy();
    // Offline, CCWIS search is not offered; the device search still answers.
    expect(screen.getByLabelText('Search CCWIS (offline)')).toBeDisabled();

    server.state.switches.offline = false;
    await syncInBackground(s);
    await fireEvent.press(screen.getByLabelText('Search CCWIS'));
    await settle(500);
    expect(await screen.findByText(/^In CCWIS for “Lindqvist” \(\d+\)$/)).toBeTruthy();
    await fireEvent.press(screen.getAllByLabelText('Add to device')[0]!);
    await settle(500);
    expect(r.getPathname()).toMatch(/^\/case\/cps\//);
    expect((await screen.findAllByText(/Lindqvist/)).length).toBeGreaterThan(0);

    // Back on the search screen, the case is on the device now.
    await go('/search');
    await fireEvent.changeText(screen.getByLabelText('Name or case number'), 'Lindqvist');
    await settle();
    expect(await screen.findByText('On this device (1)')).toBeTruthy();

    // Searching left nothing behind that would block sign-out (MOB-AUTH-05).
    await syncInBackground(s);
    await go('/more');
    await fireEvent.press(screen.getByLabelText('Sign out'));
    await settle();
    expect(await screen.findByText('Sign out and erase CCWIS data from this device?')).toBeTruthy();
  });

  it('opens a person from the case and audits the view in CCWIS at the next sync (MOB-SUM-03, MOB-SEC-04)', async () => {
    const { server, s } = await signedInAs();
    const c = await caseOnDevice(s, 'cps', 'Calder');
    const person = c.data.people[0]!;
    const r = await openApp(`/case/cps/${c.id}`);
    const name = `${person.person!.givenName} ${person.person!.familyName}`;
    await fireEvent.press((await screen.findAllByText(new RegExp(name)))[0]!);
    await settle(500);
    expect(r.getPathname()).toBe(`/person/${person.personId}`);
    expect(await screen.findByText('Date of birth')).toBeTruthy();
    expect(screen.getByText('Cases on this device')).toBeTruthy();
    await syncInBackground(s);
    expect(server.state.audit.some((a) => a.entityType === 'person.person' && a.entityId === person.personId && a.deviceId === s.ctx.deviceId)).toBe(true);
  });
});

describe('More: lock and sign out (MOB-AUTH-03, -05, MOB-SEC-02)', () => {
  it('locks now, counts wrong PINs, unlocks; refuses sign-out with unsent work, then signs out and erases', async () => {
    const { server, p, s } = await signedInAs();
    await recordVisit(s, 'cps', 'Calder');
    server.state.switches.offline = true;
    const r = await openApp('/more');
    await fireEvent.press(await screen.findByLabelText('Lock now'));
    await settle();
    expect(await screen.findByText('Locked')).toBeTruthy();
    await enterPin('000001');
    await reach(p, (st) => !st.busy && (st.message ?? '').startsWith('That PIN is not right.'));
    expect(screen.getByText('That PIN is not right. 9 attempts left before this device erases its CCWIS data.')).toBeTruthy();
    await enterPin(PIN);
    await reach(p, (st) => st.phase === 'unlocked');
    expect(screen.queryByText('Locked')).toBeNull();
    expect(r.getPathname()).toBe('/');

    await go('/more');
    await fireEvent.press(screen.getByLabelText('Sign out'));
    await settle();
    expect(await screen.findByText(/You have 1 item not yet sent to CCWIS\. Sign-out is possible once they are sent/)).toBeTruthy();
    expect(screen.queryByText('Sign out and erase CCWIS data from this device?')).toBeNull();

    server.state.switches.offline = false;
    await syncInBackground(p.session.session()!);
    await fireEvent.press(screen.getByLabelText('Sign out'));
    await settle();
    expect(await screen.findByText('Sign out and erase CCWIS data from this device?')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Cancel'));
    await settle();
    expect(screen.queryByText('Sign out and erase CCWIS data from this device?')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Sign out'));
    await settle();
    await fireEvent.press(await screen.findByLabelText('Sign out and erase'));
    await settle(500);
    await waitFor(() => expect(p.session.getState().phase).toBe('signed-out'));
    expect(await screen.findByText('You signed out. The CCWIS data on this device was erased.')).toBeTruthy();
    expect(p.session.session()).toBeNull();
  });

  it('offers a Theme: the phone setting by default, or Light or Dark for the whole app', async () => {
    await signedInAs();
    await openApp('/more');
    const checked = (label: string) => screen.getByLabelText(label).props.accessibilityState?.checked;
    const headingColour = () => StyleSheet.flatten(screen.getByText('Theme').props.style).color;
    expect(await screen.findByLabelText('System preference (default)')).toBeTruthy();
    expect(checked('System preference (default)')).toBe(true);
    expect(headingColour()).toBe(lightColors.text);

    await fireEvent.press(screen.getByLabelText('Dark'));
    await settle();
    expect(checked('Dark')).toBe(true);
    expect(checked('System preference (default)')).toBe(false);
    expect(appearancePreference()).toBe('dark');
    expect(headingColour()).toBe(darkColors.text);
    expect(screen.queryByText(/could not keep it/)).toBeNull();

    await fireEvent.press(screen.getByLabelText('Light'));
    await settle();
    expect(checked('Light')).toBe(true);
    expect(headingColour()).toBe(lightColors.text);

    await fireEvent.press(screen.getByLabelText('System preference (default)'));
    await settle();
    expect(appearancePreference()).toBe('system');
  });
});

describe('device revoked in CCWIS (MOB-SEC-03; Project Documentation §8.7)', () => {
  it('shows the sign-in screen and keeps the work; sign-in is refused until the service desk lets the device in again', async () => {
    const { server, p, s } = await signedInAs();
    const { id } = await recordVisit(s, 'cps', 'Calder');
    server.state.switches.offline = true;
    const r = await openApp('/sync');
    expect(await screen.findByText('Waiting to send (1)')).toBeTruthy();
    server.state.switches.offline = false;
    server.state.devices[s.ctx.deviceId]!.status = 'revoked';
    // The flag comes with the bootstrap, at sign-in and every 10 minutes of syncing (engine.ts).
    await act(async () => {
      await s.engine.syncNow('sign-in');
    });
    await reach(p, (st) => st.phase === 'expired');
    expect(await screen.findByText('This device can no longer use CCWIS')).toBeTruthy();
    expect(server.state.contacts.find((x) => x.id === id)).toBeUndefined();

    await fireEvent.press(screen.getByLabelText('Sign in'));
    await settle(500);
    expect(await screen.findByText(DEVICE_NOT_ALLOWED)).toBeTruthy();

    server.state.devices[s.ctx.deviceId]!.status = 'active';
    await fireEvent.press(screen.getByLabelText('Sign in'));
    await reach(p, (st) => st.phase === 'locked');
    expect(await screen.findByText('Signed in. Unlock to continue.')).toBeTruthy();
    await enterPin(PIN);
    await reach(p, (st) => st.phase === 'unlocked');
    await syncInBackground(p.session.session()!);
    expect(server.state.contacts.find((x) => x.id === id)).toBeTruthy();
    expect(r.getPathname()).not.toBe('/sign-in');
  });
});

describe('approvals (MOB-APPR-01, -02)', () => {
  it('a supervisor opens the assessment a worker submitted and approves it; the worker sees it approved', async () => {
    const server = new StandInServer();
    const w = await signedInAs('worker1', server);
    const calder = await caseOnDevice(w.s, 'cps', 'Calder');
    const child = calder.data.people.find((x) => x.roles.includes('alleged-victim'))!;
    const aid = await forms.startAssessment(w.s.ctx, 'cps', calder.id, 'safety', { childPersonId: child.personId });
    await forms.saveAnswers(w.s.ctx, aid, { threatNone: true, decision: 'safe' });
    expect((await forms.submitAssessment(w.s.ctx, aid)).ok).toBe(true);
    await w.s.engine.syncNow('submit');

    const sup = await signedInAs('supervisor1', server);
    await openApp('/forms/approvals');
    const row = (await screen.findAllByText(new RegExp(`Safety assessment.*${calder.data.caseNumber}`)))[0]!;
    await fireEvent.press(row);
    await settle(500);
    expect(await screen.findByText('Your decision')).toBeTruthy();
    // A return needs a note to the worker: nothing is sent without one.
    await fireEvent.press(screen.getByLabelText('Return to the worker'));
    await settle(500);
    expect((await screen.findAllByText(APPROVAL_MESSAGES.returnNote)).length).toBeGreaterThan(0);
    expect(server.state.approvals.some((a) => a.status === 'returned')).toBe(false);
    await fireEvent.press(screen.getByLabelText('Approve'));
    await settle(500);
    expect(await screen.findByText('Approved')).toBeTruthy();
    expect(server.state.approvals.filter((a) => a.status === 'approved').length).toBe(1);
    sup.s.engine.stop();

    await w.s.engine.syncNow('manual');
    expect((await forms.listCaseAssessments(w.s.ctx, 'cps', calder.id)).find((a) => a.id === aid)).toMatchObject({ status: 'approved' });
  });
});
