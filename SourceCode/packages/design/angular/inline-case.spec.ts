import { describe, expect, it } from 'vitest';
import { inlineCase } from './inline-case';

describe('inlineCase', () => {
  it('lowers ordinary words as before', () => {
    expect(inlineCase('Case at a glance')).toBe('case at a glance');
    expect(inlineCase('My Cases')).toBe('my cases');
  });
  it('keeps acronyms as written', () => {
    expect(inlineCase('IV-E at a glance')).toBe('IV-E at a glance');
    expect(inlineCase('CPS cases')).toBe('CPS cases');
    expect(inlineCase('Title IV-E assistance')).toBe('title IV-E assistance');
    expect(inlineCase('AFCARS files')).toBe('AFCARS files');
  });
});
