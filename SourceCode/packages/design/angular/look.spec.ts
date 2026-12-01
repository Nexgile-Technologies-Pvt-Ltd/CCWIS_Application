import { describe, expect, it } from 'vitest';
import { dueWords, firstName, greetingFor, kitTone, pageWindow, tabKeyIndex } from './look';

describe('look kit helpers (increment 251)', () => {
  it('maps danger to the error tone and keeps the others', () => {
    expect(kitTone('danger')).toBe('error');
    expect(kitTone('warning')).toBe('warning');
    expect(kitTone(undefined)).toBe('neutral');
  });

  it('greets by the local hour', () => {
    expect(greetingFor(8)).toBe('Good morning');
    expect(greetingFor(12)).toBe('Good afternoon');
    expect(greetingFor(18)).toBe('Good evening');
  });

  it('takes the first name without the synthetic prefix', () => {
    expect(firstName('SYN Intake Worker')).toBe('Intake');
    expect(firstName('  Avery Sample ')).toBe('Avery');
    expect(firstName('')).toBe('');
  });

  it('pages rows and keeps the page in range', () => {
    expect(pageWindow(23, 10, 1)).toEqual({ page: 1, pages: 3, from: 1, to: 10 });
    expect(pageWindow(23, 10, 3)).toEqual({ page: 3, pages: 3, from: 21, to: 23 });
    expect(pageWindow(23, 10, 9)).toEqual({ page: 3, pages: 3, from: 21, to: 23 });
    expect(pageWindow(0, 10, 1)).toEqual({ page: 1, pages: 1, from: 0, to: 0 });
  });

  it('moves through tabs with arrows, Home and End', () => {
    expect(tabKeyIndex('ArrowRight', 2, 3)).toBe(0);
    expect(tabKeyIndex('ArrowLeft', 0, 3)).toBe(2);
    expect(tabKeyIndex('Home', 2, 3)).toBe(0);
    expect(tabKeyIndex('End', 0, 3)).toBe(2);
    expect(tabKeyIndex('Enter', 0, 3)).toBe(-1);
  });

  it('words a due date as overdue, due today or due in days (increment 260)', () => {
    const now = Date.parse('2026-11-05T15:00:00Z');
    expect(dueWords(null, now)).toBeNull();
    expect(dueWords('2026-11-03', now)).toEqual({ label: '1 day overdue', tone: 'danger' });
    expect(dueWords('2026-11-05', now)).toEqual({ label: 'Due today', tone: 'warning' });
    expect(dueWords('2026-11-14', now)).toEqual({ label: 'Due in 9 days', tone: 'info' });
    expect(dueWords('2026-11-08T15:00:00Z', now)).toEqual({ label: 'Due in 3 days', tone: 'warning' });
  });
});
