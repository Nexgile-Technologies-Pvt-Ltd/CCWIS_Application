/**
 * Writes the body outlines the app draws (src/features/body-diagram/outlines.ts) as drawing data for
 * the CCWIS web app's read-only viewer (technical documentation §11: "same outlines and
 * coordinates"; MOB-BODY-12). Run after adding an outline version:
 *
 *   npx tsx scripts/export-web-outlines.ts
 *
 * src/features/body-diagram/web-outlines.test.ts fails while the web copy differs.
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { webOutlines, WEB_OUTLINES_FILE } from '../src/features/body-diagram/web-outlines';

const target = resolve(__dirname, WEB_OUTLINES_FILE);
writeFileSync(target, webOutlines(), 'utf8');
console.log(`Wrote ${target}`);
