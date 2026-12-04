import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { WEB_OUTLINES_FILE, webOutlines } from './web-outlines';

describe('the CCWIS web viewer draws the same outlines (MOB-BODY-12)', () => {
  it('the web copy matches the outlines the app draws', () => {
    const file = resolve(__dirname, '../../../scripts', WEB_OUTLINES_FILE);
    expect(readFileSync(file, 'utf8')).toBe(webOutlines());
  });
});
