import { describe, expect, it } from 'vitest';
import { appendDictated } from './dictation';

describe('appendDictated (CPS-009 speech to text)', () => {
  it('starts an empty field with the words', () => {
    expect(appendDictated('', 'SYN the child was alone')).toBe('SYN the child was alone');
    expect(appendDictated(null, 'SYN words')).toBe('SYN words');
  });
  it('adds a space before the words only when needed', () => {
    expect(appendDictated('SYN first.', 'SYN second')).toBe('SYN first. SYN second');
    expect(appendDictated('SYN first. ', 'SYN second')).toBe('SYN first. SYN second');
  });
});
