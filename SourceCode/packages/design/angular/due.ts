import type { Tone } from './status-chip.component';

export interface DueInfo {
  readonly tone: Tone;
  readonly label: string;
  readonly icon: string;
}

const HOUR = 3_600_000;

/**
 * Due-date highlighting used everywhere a deadline appears (prototype: Overdue / Due soon / days
 * left). Text and icon carry the meaning; the tone only reinforces it.
 */
export function dueInfo(
  dueAt: string | Date | null | undefined,
  now: Date = new Date(Date.now()),
): DueInfo | null {
  if (!dueAt) return null;
  const due = new Date(dueAt).getTime();
  const diff = due - now.getTime();
  if (diff < 0) {
    const late = -diff;
    const text =
      late < 24 * HOUR
        ? `${Math.max(1, Math.round(late / HOUR))} h overdue`
        : `${Math.round(late / (24 * HOUR))} d overdue`;
    return { tone: 'error', label: text, icon: 'error' };
  }
  if (diff < 24 * HOUR)
    return { tone: 'warning', label: `Due in ${Math.max(1, Math.round(diff / HOUR))} h`, icon: 'schedule' };
  if (diff < 3 * 24 * HOUR)
    return { tone: 'warning', label: `Due in ${Math.round(diff / (24 * HOUR))} d`, icon: 'schedule' };
  return { tone: 'info', label: `${Math.round(diff / (24 * HOUR))} days left`, icon: 'event' };
}

let displayZone: string | undefined;

/**
 * Increment 181 (video re-check: a SAFE-C's "now" was agency time, its record and grid times the
 * browser's): every shown date and time is in the agency's IANA time zone, set from the session
 * when it loads (the browser's own zone until then).
 */
export function setDisplayTimeZone(zone: string | undefined): void {
  displayZone = zone;
}

/** The zone option for Intl formatting of an instant: the agency's, once known. */
export function displayZoneOption(): { timeZone?: string } {
  return displayZone ? { timeZone: displayZone } : {};
}

/** Short date/time in the user's locale, in the agency's time zone, e.g. "Oct 7, 2:05 PM". */
export function shortDateTime(value: string | Date | null | undefined): string {
  if (!value) return '';
  return new Date(value).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    ...displayZoneOption(),
  });
}

/** A calendar date (YYYY-MM-DD, shown as it is) or the agency's date of an instant. */
export function shortDate(value: string | Date | null | undefined): string {
  if (!value) return '';
  const opts = { year: 'numeric', month: 'short', day: 'numeric' } as const;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value))
    return new Date(`${value}T12:00:00Z`).toLocaleDateString(undefined, { ...opts, timeZone: 'UTC' });
  return new Date(value).toLocaleDateString(undefined, { ...opts, ...displayZoneOption() });
}

/**
 * Value for a `datetime-local` input (YYYY-MM-DDTHH:mm) showing the instant in the agency's time
 * zone (increment 181; the browser's before), so what is typed is what the records show.
 */
export function localInputValue(at: string | number | Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    ...displayZoneOption(),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(at));
  const part = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}`;
}

/** Increment 181: the instant (ISO) of a `datetime-local` value read as the agency's wall time. */
export function fromLocalInput(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) return new Date(value).toISOString();
  const [date = '', time = '00:00'] = value.split('T');
  const [y = 0, mo = 1, d = 1] = date.split('-').map(Number);
  const [h = 0, mi = 0] = time.split(':').map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  // The zone's offset at that moment, found by showing a guess in the zone; twice for DST edges.
  let at = wall;
  for (let i = 0; i < 2; i++) {
    const shown = localInputValue(at);
    const [sd = '', st = '00:00'] = shown.split('T');
    const [sy = 0, smo = 1, sdd = 1] = sd.split('-').map(Number);
    const [sh = 0, smi = 0] = st.split(':').map(Number);
    at += wall - Date.UTC(sy, smo - 1, sdd, sh, smi);
  }
  return new Date(at).toISOString();
}
