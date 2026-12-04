import { Dictation, DICTATION_MESSAGES, deviceLanguage } from './dictation';
import { appendDictated } from './append';
import type { SpeechCapabilities, SpeechEvents, SpeechStartOptions, SpeechToTextEngine } from './types';

/** A recognizer the test drives: it records how it was started and lets the test send events. */
class StandInEngine implements SpeechToTextEngine {
  caps: SpeechCapabilities = { available: true, onDevice: true, canDownloadOffline: false };
  permission: 'granted' | 'denied' = 'granted';
  starts: SpeechStartOptions[] = [];
  events: SpeechEvents | null = null;
  stopped = 0;
  aborted = 0;
  downloads: string[] = [];
  async requestPermission() {
    return this.permission;
  }
  async capabilities() {
    return this.caps;
  }
  start(o: SpeechStartOptions, e: SpeechEvents) {
    this.starts.push(o);
    this.events = e;
  }
  stop() {
    this.stopped += 1;
  }
  abort() {
    this.aborted += 1;
  }
  async downloadOfflineModel(lang: string) {
    this.downloads.push(lang);
    return 'scheduled' as const;
  }
}

function setup(connected: boolean | null = true) {
  const engine = new StandInEngine();
  const net = { connected };
  const d = new Dictation({ engine, isConnected: async () => net.connected, lang: () => 'en-US' });
  const heard: string[] = [];
  return { engine, net, d, heard, onHeard: (t: string) => heard.push(t) };
}

describe('talk-to-text (MOB-VIS-05)', () => {
  it('MOB-VIS-05 dictates on the device when it can, so it works offline', async () => {
    const { engine, d, heard, onHeard } = setup(false);
    await d.toggle('notes', 'Notes', onHeard);
    expect(engine.starts).toEqual([{ lang: 'en-US', onDevice: true }]);
    engine.events!.onStart();
    expect(d.getState()).toMatchObject({ status: 'listening', field: 'notes', message: 'Listening. Speak to dictate into Notes.', onDevice: true });
    engine.events!.onResult('the child', false);
    expect(d.getState().interim).toBe('the child');
    engine.events!.onResult('the child was at home', true);
    engine.events!.onResult('mother present', true);
    expect(heard).toEqual(['the child was at home', 'mother present']);
    // Pressing the same button again stops it; the recognizer ends the session.
    await d.toggle('notes', 'Notes', onHeard);
    expect(engine.stopped).toBe(1);
    expect(d.getState().status).toBe('stopping');
    engine.events!.onError('client', 'Recognizer ended after Stop');
    engine.events!.onEnd();
    expect(d.getState()).toMatchObject({ status: 'idle', field: null, message: DICTATION_MESSAGES.stopped });
  });

  it('MOB-VIS-05 uses the network recognizer only while there is a connection', async () => {
    const online = setup(true);
    online.engine.caps = { available: true, onDevice: false, canDownloadOffline: true };
    await online.d.toggle('notes', 'Notes', online.onHeard);
    expect(online.engine.starts).toEqual([{ lang: 'en-US', onDevice: false }]);
    expect(online.d.getState().offerDownload).toBe(true);

    const offline = setup(false);
    offline.engine.caps = { available: true, onDevice: false, canDownloadOffline: true };
    await offline.d.toggle('notes', 'Notes', offline.onHeard);
    expect(offline.engine.starts).toEqual([]);
    expect(offline.d.getState()).toMatchObject({ status: 'idle', message: DICTATION_MESSAGES.offlineUnavailable, offerDownload: true });
    await offline.d.downloadOffline();
    expect(offline.engine.downloads).toEqual(['en-US']);
    expect(offline.d.getState().message).toBe(DICTATION_MESSAGES.downloadStarted);
  });

  it('MOB-VIS-05 falls back to the network once when the device refuses on-device recognition for the language', async () => {
    const { engine, d, onHeard } = setup(true);
    await d.toggle('notes', 'Notes', onHeard);
    engine.events!.onError('language-not-supported', 'Requested language is supported, but not yet downloaded.');
    engine.events!.onEnd();
    await new Promise((r) => setTimeout(r, 0));
    expect(engine.starts).toEqual([
      { lang: 'en-US', onDevice: true },
      { lang: 'en-US', onDevice: false },
    ]);
    expect(d.getState().onDevice).toBe(false);
    // A second refusal is reported, not retried again.
    engine.events!.onError('network', 'Network error');
    engine.events!.onEnd();
    expect(engine.starts).toHaveLength(2);
    expect(d.getState()).toMatchObject({ status: 'idle', message: DICTATION_MESSAGES.notRecognised });
  });

  it('MOB-VIS-05 says when the microphone permission is refused (MA11 b fallback: type the note)', async () => {
    const { engine, d, onHeard } = setup(true);
    engine.permission = 'denied';
    await d.toggle('notes', 'Notes', onHeard);
    expect(engine.starts).toEqual([]);
    expect(d.getState()).toMatchObject({ status: 'idle', message: DICTATION_MESSAGES.needsPermission });
  });

  it('waits for the app to return from the microphone permission screen before recording', async () => {
    const { engine, d, heard, onHeard } = setup();
    jest.spyOn(engine, 'requestPermission').mockImplementationOnce(async () => {
      d.setForeground(false);
      return 'granted';
    });

    await d.toggle('addendum', 'Addendum', onHeard);
    expect(engine.starts).toEqual([]);
    expect(d.getState()).toMatchObject({ status: 'starting', field: 'addendum' });

    d.setForeground(true);
    expect(engine.starts).toEqual([{ lang: 'en-US', onDevice: true }]);
    engine.events!.onStart();
    engine.events!.onResult('words heard before leaving', false);
    d.setForeground(false);
    expect(engine.aborted).toBe(1);
    expect(heard).toEqual(['words heard before leaving']);
    expect(d.getState().status).toBe('idle');
  });

  it('does not resume recording if the screen closes after permission is granted', async () => {
    const { engine, d, onHeard } = setup();
    jest.spyOn(engine, 'requestPermission').mockImplementationOnce(async () => {
      d.setForeground(false);
      return 'granted';
    });

    await d.toggle('addendum', 'Addendum', onHeard);
    d.finish();
    d.setForeground(true);

    expect(engine.starts).toEqual([]);
    expect(d.getState().status).toBe('idle');
  });

  it('MOB-VIS-05 keeps words heard but not finalised when the session ends or the screen closes', async () => {
    const a = setup(true);
    await a.d.toggle('notes', 'Notes', a.onHeard);
    a.engine.events!.onResult('call interrupted the', false);
    a.engine.events!.onError('interrupted', 'The audio session was interrupted');
    a.engine.events!.onEnd();
    expect(a.heard).toEqual(['call interrupted the']);
    expect(a.d.getState().message).toBe(DICTATION_MESSAGES.notRecognised);

    const b = setup(true);
    await b.d.toggle('notes', 'Notes', b.onHeard);
    b.engine.events!.onResult('leaving the home now', false);
    b.d.finish();
    expect(b.heard).toEqual(['leaving the home now']);
    expect(b.engine.aborted).toBe(1);
    // Late events from the cancelled session are ignored.
    b.engine.events!.onResult('late words', true);
    b.engine.events!.onEnd();
    expect(b.heard).toEqual(['leaving the home now']);
  });

  it('MOB-VIS-05 dictates into one field at a time', async () => {
    const { engine, d } = setup(true);
    const notes: string[] = [];
    const addendum: string[] = [];
    await d.toggle('notes', 'Notes', (t) => notes.push(t));
    engine.events!.onResult('first field', false);
    await d.toggle('addendum', 'Addendum', (t) => addendum.push(t));
    expect(notes).toEqual(['first field']);
    expect(d.getState().field).toBe('addendum');
    engine.events!.onResult('second field', true);
    expect(addendum).toEqual(['second field']);
    expect(d.isListening('addendum')).toBe(true);
    expect(d.isListening('notes')).toBe(false);
  });

  it('adds dictated text with a space, as the CCWIS web does', () => {
    expect(appendDictated('', 'Hello')).toBe('Hello');
    expect(appendDictated('Seen', 'at home')).toBe('Seen at home');
    expect(appendDictated('Seen ', 'at home')).toBe('Seen at home');
    expect(appendDictated(null, 'x')).toBe('x');
    expect(deviceLanguage()).toMatch(/^[a-z]{2,3}-/);
  });
});
