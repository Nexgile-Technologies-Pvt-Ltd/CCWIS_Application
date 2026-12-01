import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { REQUIRED_TOKENS, THEMES } from './index.js';

/**
 * Increment 251 (look kit, docs/design/look-kit.md): the intake redesign's tokens (navy header,
 * page canvas, orange accent, card radius and shadow) come out of `pnpm generate` for all seven
 * themes, and the kit's components use tokens only.
 */
const root = fileURLToPath(new URL('..', import.meta.url));
const css = readFileSync(join(root, 'styles', 'themes.css'), 'utf8');

/** The declarations of one `[data-theme='id']` block of the generated stylesheet. */
function themeBlock(id: string): string {
  const start = css.indexOf(`[data-theme='${id}'] {`);
  return start < 0 ? '' : css.slice(start, css.indexOf('}', start));
}

describe('look kit tokens (increment 251)', () => {
  it('requires the header, canvas and accent colours of every theme', () => {
    for (const token of ['--header', '--canvas', '--highlight']) expect(REQUIRED_TOKENS).toContain(token);
  });

  it.each(THEMES.map((t) => t.id))(
    'theme %s is generated with the look kit colours and card shadow',
    (id) => {
      const block = themeBlock(id);
      for (const token of ['--header:', '--header-text:', '--canvas:', '--highlight:', '--elev-card:'])
        expect(block, `${id} ${token}`).toContain(token);
    },
  );

  it('generates the card radius once for every theme', () => {
    expect(css).toMatch(/--radius-card:\s*12px;/);
  });

  it('kit components use tokens, not colour literals', () => {
    const dir = join(root, 'angular');
    const kit = [
      'breadcrumb.component.ts',
      'donut-card.component.ts',
      'empty-state.component.ts',
      'greeting-header.component.ts',
      'illustration.component.ts',
      'kpi-row.component.ts',
      'priority-alerts.component.ts',
      'recent-activity.component.ts',
      'status-tiles.component.ts',
      'useful-links.component.ts',
      'week-glance.component.ts',
      'work-queue.component.css',
      'work-queue.component.html',
      'work-queue.component.ts',
    ];
    expect(readdirSync(dir)).toEqual(expect.arrayContaining(kit));
    for (const file of kit) {
      const lines = readFileSync(join(dir, file), 'utf8')
        .split('\n')
        // A mask's alpha stops are not colours.
        .filter((l) => !l.includes('mask-image'));
      for (const line of lines) expect(line, file).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);
    }
  });
});
