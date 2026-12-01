/**
 * Phase 2 (G): pure helpers for the date-and-time picker on `<input type="datetime-local">`
 * (DatePickerService). The input's value string is the source of truth, in the native format
 * `YYYY-MM-DDTHH:mm` (seconds only when the field's `step` asks for them). Nothing here converts
 * between time zones: a wall time in is the same wall time out.
 */

/** A wall-clock date and time with no zone (month 1-12). */
export interface LocalDateTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const pad = (n: number, w = 2): string => String(n).padStart(w, '0');
const VALUE = /^(\d{4,})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?$/;

/** Reads a native datetime-local value; null when it is empty or not a real date and time. */
export function parseLocalDateTime(s: string | null | undefined): LocalDateTime | null {
  const m = VALUE.exec(s ?? '');
  if (!m) return null;
  const [year, month, day, hour, minute, second] = [m[1], m[2], m[3], m[4], m[5], m[6] ?? '0'].map(
    Number,
  ) as [number, number, number, number, number, number];
  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) return null;
  if (day < 1 || day > new Date(year, month, 0).getDate()) return null;
  return { year, month, day, hour, minute, second };
}

/**
 * Writes the native value. Seconds are written only when `withSeconds` (a `step` under a minute),
 * as the browser itself does.
 */
export function formatLocalDateTime(v: LocalDateTime, withSeconds = false): string {
  const base = `${pad(v.year, 4)}-${pad(v.month)}-${pad(v.day)}T${pad(v.hour)}:${pad(v.minute)}`;
  return withSeconds ? `${base}:${pad(v.second)}` : base;
}

/** The step of the minute list, from the input's `step` attribute (seconds; default 60). */
export function minuteStep(step: string | null | undefined): number {
  const s = Number(step);
  if (!step || !Number.isFinite(s) || s <= 0) return 1;
  if (s % 60 !== 0) return 1;
  const m = s / 60;
  // Only steps that divide an hour give a regular list; larger ones (e.g. 2 hours) keep minutes on 0.
  return m >= 60 ? 60 : 60 % m === 0 ? m : 1;
}

/** The hour step (1 unless `step` is a whole number of hours). */
export function hourStep(step: string | null | undefined): number {
  const s = Number(step);
  if (!step || !Number.isFinite(s) || s <= 0 || s % 3600 !== 0) return 1;
  const h = s / 3600;
  return 24 % h === 0 ? h : 1;
}

/** True when `step` is finer than a minute, so the value carries seconds. */
export function stepHasSeconds(step: string | null | undefined): boolean {
  const s = Number(step);
  return !!step && Number.isFinite(s) && s > 0 && s % 60 !== 0;
}

/** The minutes offered for a step: 0, step, 2·step … below 60. */
export function minuteOptions(stepMinutes: number): number[] {
  const out: number[] = [];
  const st = Math.max(1, Math.floor(stepMinutes));
  for (let m = 0; m < 60; m += st) out.push(m);
  return out;
}

/** The hours offered for an hour step (0-23). */
export function hourOptions(stepHours: number): number[] {
  const out: number[] = [];
  const st = Math.max(1, Math.floor(stepHours));
  for (let h = 0; h < 24; h += st) out.push(h);
  return out;
}

/** The nearest allowed value at or below `n` in a sorted list (the first when none is below). */
export function snapDown(n: number, options: readonly number[]): number {
  let best = options[0] ?? 0;
  for (const o of options) if (o <= n) best = o;
  return best;
}

/** 0-23 shown on a 12-hour clock: [1-12, 'AM' | 'PM']. */
export function to12Hour(hour: number): [number, 'AM' | 'PM'] {
  const h = ((hour % 24) + 24) % 24;
  return [h % 12 === 0 ? 12 : h % 12, h < 12 ? 'AM' : 'PM'];
}

/** A 12-hour clock reading back to 0-23. */
export function from12Hour(hour12: number, half: 'AM' | 'PM'): number {
  const h = hour12 % 12;
  return half === 'PM' ? h + 12 : h;
}

/**
 * Keeps a value inside `min`/`max` (native datetime-local strings; either may be blank or invalid
 * and is then ignored). Same-format values order as strings, so the comparison is lexical on the
 * normalised form.
 */
export function clampLocalDateTime(
  value: string,
  min: string | null | undefined,
  max: string | null | undefined,
  withSeconds = false,
): string {
  const v = parseLocalDateTime(value);
  if (!v) return value;
  const norm = (x: LocalDateTime) => formatLocalDateTime(x, true);
  const lo = parseLocalDateTime(min);
  const hi = parseLocalDateTime(max);
  let out = v;
  if (lo && norm(out) < norm(lo)) out = lo;
  if (hi && norm(out) > norm(hi)) out = hi;
  return formatLocalDateTime(out, withSeconds);
}

/** The wall clock of a Date in the browser (the same clock the native control and "Today" use). */
export function localDateTimeOf(d: Date): LocalDateTime {
  return {
    year: d.getFullYear(),
    month: d.getMonth() + 1,
    day: d.getDate(),
    hour: d.getHours(),
    minute: d.getMinutes(),
    second: d.getSeconds(),
  };
}

/** True when the locale shows times on a 12-hour clock (as `shortDateTime` does in en-US). */
export function uses12HourClock(locale?: string): boolean {
  try {
    const hc = new Intl.DateTimeFormat(locale, { hour: 'numeric' }).resolvedOptions().hourCycle;
    return hc === 'h12' || hc === 'h11';
  } catch {
    return true;
  }
}
