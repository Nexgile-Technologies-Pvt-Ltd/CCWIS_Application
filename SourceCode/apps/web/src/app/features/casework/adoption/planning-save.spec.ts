import { describe, expect, it } from 'vitest';
import { keepEdits, rememberVersion, versionFor } from './planning-save';

/**
 * Increment 287 (found by the adoption live walk): a second planning save made before the stop's
 * view reloads sends the version the first save returned, not the view's older one.
 */
describe('planning save versions', () => {
  it('sends the view version until a save returns a newer one', () => {
    expect(versionFor({ id: 'SYN-adp-1', version: 4 })).toBe(4);
    rememberVersion('SYN-adp-1', { id: 'SYN-adp-1', version: 5 });
    expect(versionFor({ id: 'SYN-adp-1', version: 4 })).toBe(5);
  });

  it('keeps the newer view version once the view reloads, and ignores answers without a version', () => {
    rememberVersion('SYN-adp-2', { version: 7 });
    expect(versionFor({ id: 'SYN-adp-2', version: 9 })).toBe(9);
    rememberVersion('SYN-adp-2', { message: 'saved' });
    expect(versionFor({ id: 'SYN-adp-2', version: 9 })).toBe(9);
    expect(versionFor({ id: 'SYN-adp-3', version: 1 })).toBe(1);
  });
});

describe('keepEdits', () => {
  it('keeps the model while a form holds unsaved edits (increment 287)', () => {
    expect(keepEdits([{ dirty: false }, { dirty: true }])).toBe(true);
    expect(keepEdits([{ dirty: false }, { dirty: null }])).toBe(false);
    expect(keepEdits([])).toBe(false);
  });
});
