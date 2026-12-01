import { describe, expect, it } from 'vitest';
import { fallbackTitle } from './history-ongoing';

describe('fallbackTitle', () => {
  it('turns an event key into a readable title', () => {
    expect(fallbackTitle('casework.program-changed')).toBe('Program changed');
    expect(fallbackTitle('plain')).toBe('Plain');
  });
});
