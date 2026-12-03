/**
 * Time on the device (Spec, tech §3.2 and §12.3). CCWIS judges times by server time (B5), so the
 * device keeps its offset from the server clock and uses corrected time for new timestamps; it
 * stores raw device time too. Visit dates follow the agency's time zone (America/Chicago for
 * Missouri, SourceCode/tenants/missouri/pack.json:7).
 */
export interface Clock {
  /** Raw device time in ms. */
  deviceNow(): number;
  /** Device time corrected by the last measured offset from server time. */
  now(): number;
  offsetMs(): number;
  setOffsetMs(ms: number): void;
}

export function createClock(device: () => number = () => Date.now(), initialOffset = 0): Clock {
  let offset = initialOffset;
  return {
    deviceNow: device,
    now: () => device() + offset,
    offsetMs: () => offset,
    setOffsetMs: (ms) => {
      offset = ms;
    },
  };
}

/** Offset of server time from device time, from one ping (half the round trip counts as travel). */
export function measureOffset(serverTimeIso: string, sentAtDeviceMs: number, receivedAtDeviceMs: number): number {
  const server = Date.parse(serverTimeIso);
  const midpoint = sentAtDeviceMs + (receivedAtDeviceMs - sentAtDeviceMs) / 2;
  return Math.round(server - midpoint);
}

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(tz, f);
  }
  return f;
}

export function zonedParts(ms: number, tz: string): ZonedParts {
  const parts: Record<string, number> = {};
  for (const p of formatter(tz).formatToParts(new Date(ms))) {
    if (p.type !== 'literal') parts[p.type] = Number(p.value);
  }
  return {
    year: parts.year ?? 1970,
    month: parts.month ?? 1,
    day: parts.day ?? 1,
    hour: (parts.hour ?? 0) % 24,
    minute: parts.minute ?? 0,
    second: parts.second ?? 0,
  };
}

/** Minutes the zone is ahead of UTC at this instant (America/Chicago: -360 or -300). */
export function zoneOffsetMinutes(ms: number, tz: string): number {
  const p = zonedParts(ms, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / 60000);
}

const pad = (n: number, w = 2) => String(Math.abs(n)).padStart(w, '0');

/** ISO 8601 with the zone's offset, as CCWIS's `z.string().datetime({ offset: true })` accepts. */
export function toZonedIso(ms: number, tz: string): string {
  const p = zonedParts(ms, tz);
  const off = zoneOffsetMinutes(ms, tz);
  const sign = off < 0 ? '-' : '+';
  return (
    `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}` +
    `${sign}${pad(Math.floor(Math.abs(off) / 60))}:${pad(Math.abs(off) % 60)}`
  );
}

/** The instant for a wall-clock date and time in the zone (handles daylight-saving changes). */
export function fromZonedWallClock(
  wall: { year: number; month: number; day: number; hour: number; minute: number },
  tz: string,
): number {
  const guess = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute);
  let ms = guess - zoneOffsetMinutes(guess, tz) * 60000;
  // A second pass settles instants next to a daylight-saving change.
  ms = guess - zoneOffsetMinutes(ms, tz) * 60000;
  return ms;
}

/** Month key `YYYY-MM` in the agency's zone (monthly visits are counted per zone month). */
export function monthKey(ms: number, tz: string): string {
  const p = zonedParts(ms, tz);
  return `${p.year}-${pad(p.month)}`;
}

export function dayOfMonth(ms: number, tz: string): number {
  return zonedParts(ms, tz).day;
}

export function formatDate(ms: number, tz: string): string {
  return new Intl.DateTimeFormat('en-US', { timeZone: tz, month: 'short', day: 'numeric', year: 'numeric' }).format(
    new Date(ms),
  );
}

export function formatDateTime(ms: number, tz: string): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(ms));
}

export function formatTime(ms: number, tz: string): string {
  return new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(new Date(ms));
}

/** Age in whole years on a date (birth date `YYYY-MM-DD`). */
export function ageOn(birthDate: string, ms: number, tz: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthDate);
  if (!m) return null;
  const today = zonedParts(ms, tz);
  let age = today.year - Number(m[1]);
  if (today.month < Number(m[2]) || (today.month === Number(m[2]) && today.day < Number(m[3]))) age -= 1;
  return age;
}

/** "in 3 h", "2 d ago": short relative text for due items. */
export function relative(targetMs: number, nowMs: number): string {
  const diff = targetMs - nowMs;
  const abs = Math.abs(diff);
  const mins = Math.round(abs / 60000);
  let text: string;
  if (mins < 1) text = 'now';
  else if (mins < 60) text = `${mins} min`;
  else if (mins < 48 * 60) text = `${Math.round(mins / 60)} h`;
  else text = `${Math.round(mins / 1440)} d`;
  if (text === 'now') return text;
  return diff >= 0 ? `in ${text}` : `${text} ago`;
}
