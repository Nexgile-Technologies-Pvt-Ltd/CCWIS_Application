import { describe, expect, it } from 'vitest';
import { PRODUCT_DEFAULTS } from './index.js';

const table = (key: string) => PRODUCT_DEFAULTS.codeTables.find((t) => t.key === key)!;

/** Demo validation of video 1 "CW - CPS IR" (2026-11-06): defaults the video shows. */
describe('video 1 CPS-IR defaults', () => {
  it('A1.82: Find Individual searches by the CJAMS identifier kinds (generic names)', () => {
    expect(table('identifier-type').values.map((v) => v.key)).toEqual(
      expect.arrayContaining([
        'ssn',
        'state-id',
        'fein',
        'complaint-number',
        'petition-folder-id',
        'legacy-number',
      ]),
    );
  });
});
