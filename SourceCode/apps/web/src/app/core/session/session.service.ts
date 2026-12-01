import { HttpClient } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { setDisplayTimeZone } from '@ccwis/design/angular';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';

export type Level = 'none' | 'read' | 'use' | 'full';
const ORDER: readonly Level[] = ['none', 'read', 'use', 'full'];

export interface SessionView {
  readonly userId: string;
  readonly displayName: string;
  readonly agencyName: string;
  readonly roles: readonly string[];
  readonly permissions: Readonly<Record<string, Level>>;
  /** The agency's IANA time zone (dates are checked there on the server). */
  readonly timeZone?: string;
  /** Increment 112 (user menu): roles by name, the home team and the email. */
  readonly profile?: {
    readonly email: string;
    readonly roleNames: readonly string[];
    readonly team: string | null;
    /** Increment 222: the work phone with its extension; null when not recorded. */
    readonly phone?: string | null;
  };
  /**
   * Increment 262: the tenant branding setting. `logo` is a data URL shown at the top left; null (or
   * an older API without it) shows the agency name instead.
   */
  readonly branding?: { readonly logo: string | null; readonly logoAlt: string };
}

let agencyTimeZone: string | undefined;

/**
 * Today as `YYYY-MM-DD` in the agency's time zone, the date the server checks "not in the future"
 * against; the browser's own date until the session has loaded.
 */
export function agencyToday(at: number = Date.now()): string {
  return new Intl.DateTimeFormat('en-CA', agencyTimeZone ? { timeZone: agencyTimeZone } : {}).format(
    new Date(at),
  );
}

/**
 * Increment 147: now in the agency's time zone as a form date-time (YYYY-MM-DDTHH:mm), e.g. the
 * CJAMS "Date Time Assessment Initiated" that starts at now.
 */
export function agencyNow(at: number = Date.now()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    ...(agencyTimeZone ? { timeZone: agencyTimeZone } : {}),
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

/**
 * The signed-in user's session from the server. The UI hides what the server would refuse;
 * the server still checks every request (PR1).
 */
@Injectable({ providedIn: 'root' })
export class SessionService {
  private readonly http = inject(HttpClient);
  readonly session = signal<SessionView | null>(null);

  async load(): Promise<SessionView> {
    const s = await firstValueFrom(this.http.get<SessionView>(`${environment.apiBase}/platform/session`));
    agencyTimeZone = s.timeZone;
    setDisplayTimeZone(s.timeZone); // Increment 181: records and lists show agency time, as forms do.
    this.session.set(s);
    return s;
  }

  can(key: string, level: Exclude<Level, 'none'>): boolean {
    const granted = this.session()?.permissions[key] ?? 'none';
    return ORDER.indexOf(granted) >= ORDER.indexOf(level);
  }
}
