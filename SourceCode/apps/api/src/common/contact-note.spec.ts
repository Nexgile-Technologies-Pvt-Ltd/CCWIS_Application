import { describe, expect, it } from 'vitest';
import { noteNarrative, RichNote, richNoteText } from './contact-note.js';

describe('contact note rich text (increment 150)', () => {
  it('keeps structure only: unknown block types and span attributes are refused', () => {
    expect(RichNote.safeParse({ blocks: [{ type: 'p', lines: [[{ text: 'x', b: true }]] }] }).success).toBe(
      true,
    );
    expect(RichNote.safeParse({ blocks: [{ type: 'script', lines: [[{ text: 'x' }]] }] }).success).toBe(
      false,
    );
    expect(
      RichNote.safeParse({ blocks: [{ type: 'p', lines: [[{ text: 'x', style: 'color:red' }]] }] }).success,
    ).toBe(false);
    expect(RichNote.safeParse({ blocks: [] }).success).toBe(false);
  });

  it('derives the plain narrative: one line per paragraph, heading or list item', () => {
    const note = RichNote.parse({
      blocks: [
        { type: 'h', lines: [[{ text: 'SYN visit' }]] },
        { type: 'p', align: 'center', lines: [[{ text: 'SYN: ', b: true }, { text: 'all well.' }]] },
        { type: 'ul', lines: [[{ text: 'school' }], [{ text: 'meals' }]] },
        { type: 'ol', lines: [[{ text: 'call back' }]] },
      ],
    });
    expect(richNoteText(note)).toBe('SYN visit\nSYN: all well.\n- school\n- meals\n1. call back');
    expect(noteNarrative({ narrative: 'ignored', notes: note })).toBe(richNoteText(note));
    expect(noteNarrative({ narrative: '  plain  ' })).toBe('plain');
  });
});
