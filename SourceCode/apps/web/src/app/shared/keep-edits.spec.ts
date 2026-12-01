import { describe, expect, it } from 'vitest';
import { keepEdits } from './keep-edits';

const blank = { channel: 'phone', county: '', narrativeHtml: '', immediate: {} as Record<string, boolean> };

describe('keepEdits (a record reload while the user types)', () => {
  it("keeps the user's unsaved narrative and takes the reloaded fields they did not touch", () => {
    const current = { ...blank, narrativeHtml: '<p>SYN caller asked for help.</p>' };
    const fresh = { ...blank, county: 'SYN-County' };
    const out = keepEdits(current, blank, fresh);
    expect(out.narrativeHtml).toBe('<p>SYN caller asked for help.</p>');
    expect(out.county).toBe('SYN-County');
  });

  it('takes the saved value once the edit is on the server', () => {
    const current = { ...blank, narrativeHtml: '<p>SYN saved</p>' };
    const fresh = { ...blank, narrativeHtml: '<p>SYN saved</p>' };
    expect(keepEdits(current, blank, fresh)).toEqual(fresh);
  });

  it('compares nested fields by value', () => {
    const current = { ...blank, immediate: {} };
    const fresh = { ...blank, immediate: { 'child-alone': true } };
    expect(keepEdits(current, blank, fresh).immediate).toEqual({ 'child-alone': true });
  });
});
