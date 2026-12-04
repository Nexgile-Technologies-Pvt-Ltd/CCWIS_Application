import { emptyDraft, textToRichNote } from '@/core/domain/contact-note-rules';
import { ReadAloud, READ_ALOUD_MESSAGES, splitForSpeech } from './read-aloud';
import { intakeSummarySpeechText, noteSpeechText, spokenNotes } from './speech-text';
import type { SpeakCallbacks, TextToSpeechEngine } from './types';

class StandInTts implements TextToSpeechEngine {
  max = 50;
  spoken: string[] = [];
  current: SpeakCallbacks | null = null;
  stops = 0;
  maxInputLength() {
    return this.max;
  }
  speak(text: string, o: { language: string } & SpeakCallbacks) {
    this.spoken.push(text);
    this.current = o;
  }
  async stop() {
    this.stops += 1;
    this.current?.onStopped?.();
  }
  done() {
    this.current?.onDone?.();
  }
}

describe('read aloud (MOB-VIS-09)', () => {
  it('MOB-VIS-09 splits long text below the platform limit at natural boundaries', () => {
    const text = 'First sentence here. Second sentence follows it.\nA new paragraph starts. ' + 'word '.repeat(30);
    const parts = splitForSpeech(text, 50);
    expect(parts.every((p) => p.length <= 50)).toBe(true);
    expect(parts[0]).toBe('First sentence here. Second sentence follows it.');
    expect(parts[1]).toBe('A new paragraph starts.');
    expect(parts.join(' ').replace(/\s+/g, ' ')).toBe(text.replace(/\s+/g, ' ').trim());
    expect(splitForSpeech('   ', 10)).toEqual([]);
    expect(splitForSpeech('x'.repeat(25), 10)).toEqual(['x'.repeat(10), 'x'.repeat(10), 'x'.repeat(5)]);
  });

  it('MOB-VIS-09 reads every part in order, then reports it finished', async () => {
    const tts = new StandInTts();
    const r = new ReadAloud(tts, () => 'en-US');
    await r.toggle('note-1', 'One sentence that is fairly long. Another sentence that is also long.');
    expect(r.getState()).toEqual({ speaking: 'note-1', last: 'note-1', message: READ_ALOUD_MESSAGES.reading });
    expect(tts.spoken).toEqual(['One sentence that is fairly long.']);
    tts.done();
    expect(tts.spoken).toEqual(['One sentence that is fairly long.', 'Another sentence that is also long.']);
    tts.done();
    expect(r.getState()).toEqual({ speaking: null, last: 'note-1', message: READ_ALOUD_MESSAGES.done });
  });

  it('MOB-VIS-09 stops when the same button is pressed again, and one reading replaces another', async () => {
    const tts = new StandInTts();
    const r = new ReadAloud(tts, () => 'en-US');
    await r.toggle('note-1', 'Short note.');
    await r.toggle('note-1', 'Short note.');
    expect(tts.stops).toBe(1);
    expect(r.getState()).toEqual({ speaking: null, last: 'note-1', message: READ_ALOUD_MESSAGES.stopped });
    await r.toggle('note-1', 'Short note.');
    const old = tts.current!;
    await r.toggle('report-1', 'Report text.');
    expect(r.isSpeaking('report-1')).toBe(true);
    // The replaced reading's late "done" does not move the new one on.
    old.onDone?.();
    expect(tts.spoken).toEqual(['Short note.', 'Short note.', 'Report text.']);
  });

  it('builds the note text in the order of CCWIS’s own text version, without list markers', () => {
    const draft = {
      ...emptyDraft(),
      type: 'home-visit',
      purposes: ['cps'],
      occurredAt: '2026-12-03T14:00:00-06:00',
      endedAt: '2026-12-03T15:00:00-06:00',
      locationCode: 'family-home',
      direction: 'initiated',
      completed: true,
      participantPersonIds: ['p1'],
      subjectPersonIds: ['p2'],
      otherPersons: [{ name: 'Pat Neighbor' }],
      travelMinutes: 20,
      notes: textToRichNote('Saw the child.\n- Child well\n1. Next visit Friday'),
    };
    const text = noteSpeechText(
      { draft, contactNumber: 'CN-000123', author: 'Alex Worker', addenda: [{ narrative: 'Added later.', createdAt: '2026-12-04T09:00:00-06:00', authorName: 'Alex Worker' }] },
      {
        codes: {
          'contact-type': [{ key: 'home-visit', label: 'Home visit' }],
          'contact-purpose': [{ key: 'cps', label: 'CPS' }],
          'contact-location': [{ key: 'family-home', label: 'Family home' }],
          'contact-direction': [{ key: 'initiated', label: 'Initiated' }],
        },
        name: (id) => ({ p1: 'Dana Example', p2: 'Mia Example' })[id] ?? 'Unknown person',
        timeZone: 'America/Chicago',
      },
    );
    expect(text.split('\n')).toEqual([
      'Contact note CN-000123.',
      'Contact purpose: CPS.',
      'Contact type: Home visit.',
      'Contact location: Family home.',
      'Start: Dec 3, 2026, 2:00 PM.',
      'End: Dec 3, 2026, 3:00 PM.',
      'Contact duration: 1 Hr(s) 0 Min(s).',
      'Travel duration: 0 Hr(s) 20 Min(s).',
      'Contact was: Initiated, Completed.',
      'Involved persons: Dana Example, Pat Neighbor.',
      'Who is the subject of the contact: Mia Example.',
      'Entered by: Alex Worker.',
      'Notes:',
      'Saw the child.',
      'Child well',
      'Next visit Friday',
      'Addendum Dec 4, 2026, 9:00 AM by Alex Worker:',
      'Added later.',
    ]);
    expect(spokenNotes('- a\n2) b\nplain')).toBe('a\nb\nplain');
  });

  it('builds a report summary text to read aloud', () => {
    const text = intakeSummarySpeechText(
      {
        reportNumber: 'R-2026-00001',
        receivedAt: '2026-12-01T10:00:00-06:00',
        narrative: 'Synthetic report narrative.',
        allegations: [{ victimName: 'Mia Example', maltreatment: 'Neglect', maltreatorName: null }],
        responseLabel: '24-hour response',
      },
      'America/Chicago',
    );
    expect(text).toBe(
      'Report R-2026-00001.\nReceived: Dec 1, 2026, 10:00 AM.\nResponse: 24-hour response.\nAllegation: Mia Example, Neglect.\nSynthetic report narrative.',
    );
  });
});
