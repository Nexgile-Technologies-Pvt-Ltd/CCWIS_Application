import type { Tone } from './status-chip.component';

/**
 * Increment 251 (the look kit, docs/design/look-kit.md): the pure helpers behind the kit's page
 * pieces, so they are unit tested once and every module shows the same words.
 */

/** A kit tone. `danger` is a friendlier name for the `error` tone; both draw the same. */
export type KitTone = Tone | 'danger';

/** The design-system tone of a kit tone (`danger` is `error`). */
export function kitTone(tone: KitTone | null | undefined): Tone {
  return tone === 'danger' ? 'error' : (tone ?? 'neutral');
}

/** "Good morning" before noon, "Good afternoon" before 18:00, then "Good evening" (local hours). */
export function greetingFor(hour: number): 'Good morning' | 'Good afternoon' | 'Good evening' {
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
}

/** The first name of a display name, without the synthetic "SYN" prefix. */
export function firstName(displayName: string): string {
  const words = displayName
    .replace(/^SYN\s+/i, '')
    .trim()
    .split(/\s+/);
  return words[0] ?? '';
}

/** The page of a pager: the rows from and to (1-based, 0 when empty) and the page count. */
export interface PageWindow {
  readonly page: number;
  readonly pages: number;
  readonly from: number;
  readonly to: number;
}

/** The window of rows a pager shows; the page is kept between 1 and the last page. */
export function pageWindow(total: number, size: number, page: number): PageWindow {
  const pages = Math.max(1, Math.ceil(total / Math.max(1, size)));
  const p = Math.min(pages, Math.max(1, page));
  return {
    page: p,
    pages,
    from: total ? (p - 1) * size + 1 : 0,
    to: Math.min(total, p * size),
  };
}

/** The index a WAI-ARIA tab list moves to for a key (arrows wrap, Home, End); -1 for other keys. */
export function tabKeyIndex(key: string, current: number, count: number): number {
  if (count <= 0) return -1;
  switch (key) {
    case 'ArrowRight':
      return (current + 1) % count;
    case 'ArrowLeft':
      return (current - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return -1;
  }
}

const DAY_MS = 86_400_000;

/**
 * Increment 260 (look kit append): the due pill's words of increment 224 ("3 days overdue", "Due
 * today", "Due in 2 days") with a tone, for a module work queue grouped Overdue / Coming up. Null
 * without a due date. A date-only value (`2026-11-14`) is due at the end of that UTC day.
 */
export function dueWords(
  dueAt: string | null | undefined,
  now: number,
): { label: string; tone: KitTone } | null {
  if (!dueAt) return null;
  const at = /^\d{4}-\d{2}-\d{2}$/.test(dueAt) ? Date.parse(`${dueAt}T23:59:59Z`) : Date.parse(dueAt);
  const ms = at - now;
  if (ms < 0) {
    const d = Math.max(1, Math.floor(-ms / DAY_MS));
    return { label: `${d} ${d === 1 ? 'day' : 'days'} overdue`, tone: 'danger' };
  }
  const d = Math.floor(ms / DAY_MS);
  return d === 0
    ? { label: 'Due today', tone: 'warning' }
    : { label: `Due in ${d} ${d === 1 ? 'day' : 'days'}`, tone: d <= 7 ? 'warning' : 'info' };
}
