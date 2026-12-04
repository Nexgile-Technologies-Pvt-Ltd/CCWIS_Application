import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { ScrollView } from 'react-native';
import { StandInServer } from '../../../../test/stand-in-ccwis/src/server';
import { defaultReferenceData } from '../../../../test/stand-in-ccwis/src/codes';
import { createDevice, type TestDevice } from '../../../../test/device';
import * as contacts from '@/core/db/repos/contacts';
import { setMetaJson } from '@/core/db/repos/meta';
import { textToRichNote } from '@/core/domain/contact-note-rules';
import { toZonedIso } from '@/core/util/time';
import { INJURY_CATEGORY_PERMISSION } from '@/features/body-diagram';
import * as body from '@/features/body-diagram/service';
import { routes } from '@/features/routes';
import * as visits from '@/services/contacts';
import { VisitsPlatformProvider, type VisitsPlatform } from '../hooks';
import type { SpeakCallbacks, TextToSpeechEngine } from '../read-aloud/types';
import type { SpeechCapabilities, SpeechEvents, SpeechStartOptions, SpeechToTextEngine } from '../speech/types';
import { NewVisitScreen } from './NewVisitScreen';
import { VisitNoteScreen } from './VisitNoteScreen';

// The Expo speech modules are native; the screens get fakes through VisitsPlatformProvider.
jest.mock('expo-speech-recognition', () => ({ ExpoSpeechRecognitionModule: {} }));
jest.mock('expo-speech', () => ({ speak: jest.fn(), stop: jest.fn(), maxSpeechInputLength: 4000 }));

class StandInRecognizer implements SpeechToTextEngine {
  caps: SpeechCapabilities = { available: true, onDevice: true, canDownloadOffline: false };
  starts: SpeechStartOptions[] = [];
  events: SpeechEvents | null = null;
  async requestPermission() {
    return 'granted' as const;
  }
  async capabilities() {
    return this.caps;
  }
  start(o: SpeechStartOptions, e: SpeechEvents) {
    this.starts.push(o);
    this.events = e;
  }
  stop() {
    this.events?.onEnd();
  }
  abort() {
    this.events?.onEnd();
  }
}

class StandInSpeaker implements TextToSpeechEngine {
  spoken: string[] = [];
  current: SpeakCallbacks | null = null;
  maxInputLength() {
    return 4000;
  }
  speak(text: string, o: { language: string } & SpeakCallbacks) {
    this.spoken.push(text);
    this.current = o;
    o.onStart?.();
  }
  async stop() {
    this.current?.onStopped?.();
  }
}

const label = (table: string, key: string) => defaultReferenceData().find((t) => t.key === table)!.values.find((v) => v.key === key)!.label;

describe('visit note screens (MOB-VIS-01..07, 09)', () => {
  let server: StandInServer;
  let dev: TestDevice;
  let stt: StandInRecognizer;
  let tts: StandInSpeaker;
  let platform: VisitsPlatform;

  beforeEach(async () => {
    server = new StandInServer();
    dev = await createDevice(server);
    await dev.engine.syncNow('sign-in');
    stt = new StandInRecognizer();
    tts = new StandInSpeaker();
    platform = { speechToText: () => stt, textToSpeech: () => tts, isConnected: async () => false, language: () => 'en-US' };
  });

  afterEach(() => dev.engine.stop());

  const calder = () => server.state.cases.find((c) => c.caseLabel === 'Calder family')!;

  async function startNote(): Promise<string> {
    const c = calder();
    const created = jest.fn();
    const view = await render(<NewVisitScreen ctx={dev.ctx} kind={c.kind} caseId={c.id} onCreated={created} />);
    await waitFor(() => expect(created).toHaveBeenCalledTimes(1));
    await view.unmount();
    return created.mock.calls[0]![0] as string;
  }

  function showNote(id: string, extra: Partial<React.ComponentProps<typeof VisitNoteScreen>> = {}) {
    return render(
      <VisitsPlatformProvider platform={platform}>
        <VisitNoteScreen ctx={dev.ctx} id={id} {...extra} />
      </VisitsPlatformProvider>,
    );
  }

  const choose = async (field: string, option: string) => {
    await fireEvent.press(screen.getByLabelText(`Choose ${field.toLowerCase()}`));
    await fireEvent.press(within(screen.getByLabelText(field)).getByLabelText(option));
  };

  it('MOB-VIS-01 starts the note on the device at once and refuses a case that is not there', async () => {
    const id = await startNote();
    const row = await contacts.getContact(dev.db, id);
    expect(row).toMatchObject({ caseId: calder().id, state: 'draft' });

    const created = jest.fn();
    await render(<NewVisitScreen ctx={dev.ctx} kind="cps" caseId="no-such-case" onCreated={created} />);
    expect(await screen.findByText(/This case is not on this device/)).toBeTruthy();
    expect(created).not.toHaveBeenCalled();
  });

  it('MOB-VIS-01, -03, -05 fills the note on the phone, dictates into Notes, saves as it goes and submits offline', async () => {
    const id = await startNote();
    const titles: string[] = [];
    await showNote(id, { onTitle: (t) => titles.push(t) });
    expect(await screen.findByLabelText('Start visit')).toBeTruthy();
    expect(titles).toContain('Add notes');

    const c = calder();
    const child = c.people[0]!;
    const childName = `${child.person!.givenName} ${child.person!.familyName}`;

    await fireEvent.press(screen.getByLabelText('Start visit'));
    await choose('Contact type', label('contact-type', 'home-visit'));
    await choose('Contact location', label('contact-location', 'family-home'));
    await fireEvent.press(within(screen.getByTestId('visit-participants')).getAllByRole('checkbox')[0]!);
    await fireEvent.press(within(screen.getByTestId('visit-subjects')).getAllByRole('checkbox')[0]!);
    await fireEvent.press(screen.getByLabelText('Completed'));
    await fireEvent.changeText(screen.getByLabelText('Notes'), 'Saw the child at home.');

    // MOB-VIS-05: talk-to-text adds to the end of the notes; on the device, so it works offline.
    await fireEvent.press(screen.getByLabelText('Dictate into Notes'));
    await waitFor(() => expect(stt.events).not.toBeNull());
    expect(stt.starts[0]).toEqual({ lang: 'en-US', onDevice: true });
    await act(async () => stt.events!.onStart());
    expect(await screen.findByLabelText('Stop dictation into Notes')).toBeTruthy();
    await act(async () => stt.events!.onResult('mother was present', true));
    await waitFor(() => expect(screen.getByLabelText('Notes').props.value).toBe('Saw the child at home. mother was present'));
    await fireEvent.press(screen.getByLabelText('Stop dictation into Notes'));
    await fireEvent.press(screen.getByLabelText('End visit'));

    // MOB-VIS-03: every change is already in the encrypted store.
    await waitFor(async () => {
      const row = await contacts.getContact(dev.db, id);
      expect(row!.draft!.participantPersonIds).toEqual([child.personId]);
      expect(row!.draft!.type).toBe('home-visit');
      expect(row!.draft!.endedAt).not.toBeNull();
    });

    const scrollTo = jest.spyOn(ScrollView.prototype, 'scrollTo');
    await fireEvent.press(screen.getByLabelText('Submit'));
    expect(await screen.findByText('Submitted. It will send when CCWIS is reachable.')).toBeTruthy();
    // Submit is at the bottom of the form; the screen goes back to the top, where that status shows.
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ y: 0 }));
    scrollTo.mockRestore();
    expect(titles).toContain('View notes');
    expect(screen.queryByLabelText('Notes')).toBeNull();
    expect(screen.getAllByText(childName, { exact: false }).length).toBeGreaterThan(0);

    await act(async () => {
      await dev.engine.syncNow('submit');
    });
    const sent = server.state.contacts.find((x) => x.id === id)!;
    expect(sent).toBeTruthy();
    expect(await screen.findByText(new RegExp(`In CCWIS · Contact ID ${sent.contactNumber}`))).toBeTruthy();

    await fireEvent.press(await screen.findByRole('button', { name: 'Correct the note' }));
    expect(await screen.findByLabelText('Notes')).toHaveProp('value', 'Saw the child at home. mother was present');
    expect(titles).toContain('Edit notes');
    const headings = screen.getAllByRole('header').map((heading) => heading.props.children);
    expect(headings.indexOf('Visit notes')).toBeGreaterThanOrEqual(0);
    expect(headings.indexOf('Visit notes')).toBeLessThan(headings.indexOf('Contact'));
  });

  it('MOB-VIS-01 names every required field left empty, with the web form labels, and submits nothing', async () => {
    const id = await startNote();
    await showNote(id);
    await screen.findByLabelText('Start visit');
    await fireEvent.press(screen.getByLabelText('Submit'));
    expect(await screen.findByText('The note was not submitted')).toBeTruthy();
    const message = screen.getByText(/^Fill in the required fields: /);
    expect(message).toHaveTextContent(/Contact type/);
    expect(message).toHaveTextContent(/Involved persons/);
    expect(message).toHaveTextContent(/Notes/);
    const row = await contacts.getContact(dev.db, id);
    expect(row!.state).toBe('draft');
    expect(server.state.contacts.find((x) => x.id === id)).toBeUndefined();
  });

  it('MOB-VIS-09 reads the note aloud and stops on a second press', async () => {
    const id = await startNote();
    await showNote(id);
    await screen.findByLabelText('Start visit');
    await fireEvent.changeText(screen.getByLabelText('Notes'), 'The family asked for a second visit.');
    await fireEvent.press(screen.getByLabelText('Read this note aloud'));
    await waitFor(() => expect(tts.spoken.join(' ')).toContain('The family asked for a second visit.'));
    await fireEvent.press(await screen.findByLabelText('Stop reading this note'));
    expect(await screen.findByLabelText('Read this note aloud')).toBeTruthy();
  });

  it('MOB-VIS-01 links the note to its photos and files, and to its body diagram for workers with injury access', async () => {
    await setMetaJson(dev.db, 'permissions', {});
    const id = await startNote();
    const c = calder();
    const onOpen = jest.fn();
    await showNote(id, { onOpen });
    await fireEvent.press(await screen.findByLabelText('Photos and files'));
    expect(onOpen).toHaveBeenCalledWith(routes.media({ kind: c.kind, caseId: c.id, ownerType: 'contact', ownerId: id, label: 'Visit note' }));
    // MOB-BODY-10: no injury category, no body diagram.
    expect(screen.queryByLabelText('Body diagram')).toBeNull();

    await act(async () => {
      await setMetaJson(dev.db, 'permissions', { [INJURY_CATEGORY_PERMISSION]: 'read' });
      dev.db.touch('case_record');
    });
    await fireEvent.press(await screen.findByLabelText('Body diagram'));
    expect(onOpen).toHaveBeenLastCalledWith(routes.bodyDiagram(id));
  });

  it('MOB-BODY-08 an unfinished body diagram stops the submit, and the message links to it', async () => {
    await setMetaJson(dev.db, 'permissions', { [INJURY_CATEGORY_PERMISSION]: 'use' });
    const id = await startNote();
    const c = calder();
    const child = c.people[0]!.personId;
    const row = (await contacts.getContact(dev.db, id))!;
    const start = Math.floor((Date.now() - 60 * 60_000) / 60_000) * 60_000;
    await visits.saveDraft(dev.ctx, id, {
      ...row.draft!,
      occurredAt: toZonedIso(start, dev.ctx.timeZone),
      endedAt: toZonedIso(start + 30 * 60_000, dev.ctx.timeZone),
      type: 'home-visit',
      locationCode: 'family-home',
      participantPersonIds: [child],
      subjectPersonIds: [child],
      completed: true,
      notes: textToRichNote('Saw the child at home.'),
    });
    const diagramId = await body.startDiagram(dev.ctx, id, child);
    await body.addMarker(dev.ctx, diagramId, { view: 'front', x: 0.73, y: 0.35 });

    const onOpen = jest.fn();
    await showNote(id, { onOpen });
    await fireEvent.press(await screen.findByLabelText('Submit'));
    await fireEvent.press(await screen.findByLabelText('Open the body diagram'));
    expect(onOpen).toHaveBeenCalledWith(routes.bodyDiagram(id));
    expect((await contacts.getContact(dev.db, id))!.state).toBe('draft');
  });

  it('MOB-VIS-03 does not keep a new note the worker left without entering anything', async () => {
    const id = await startNote();
    const view = await showNote(id);
    await screen.findByLabelText('Start visit');
    await view.unmount();
    await waitFor(async () => expect(await contacts.getContact(dev.db, id)).toBeNull());
  });
});
