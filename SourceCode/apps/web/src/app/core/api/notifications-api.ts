import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';

/** Increment 162: one notification in the user's inbox (`GET /notifications`). */
export interface NotificationItem {
  readonly id: string;
  readonly type: string;
  readonly typeLabel: string;
  readonly source: 'system' | 'external';
  readonly priority: 'low' | 'normal' | 'high' | 'urgent';
  readonly subject: string;
  readonly body: string;
  readonly recordType: string | null;
  readonly recordId: string | null;
  readonly recordLabel: string | null;
  readonly link: string;
  readonly dueAt: string | null;
  readonly receivedAt: string;
  readonly read: boolean;
  readonly readAt: string | null;
}

export interface NotificationPage {
  readonly items: NotificationItem[];
  readonly total: number;
  readonly unread: number;
  readonly page: number;
  readonly pageSize: number;
}

export type EmailChoice = 'off' | 'immediate' | 'daily';

export interface NotificationPreferences {
  readonly version: number;
  readonly types: {
    readonly type: string;
    readonly label: string;
    readonly mandatory: boolean;
    readonly inApp: boolean;
    readonly email: EmailChoice;
  }[];
  readonly quietStart: string | null;
  readonly quietEnd: string | null;
  readonly allowed: { readonly email: boolean; readonly digest: boolean; readonly quietHours: boolean };
}

export interface InboxFilter {
  readonly state: 'all' | 'unread' | 'read';
  readonly source?: 'system' | 'external';
  readonly page: number;
  readonly pageSize?: number;
}

/** The notification inbox and preferences (increment 162); the server limits each call to the user's own. */
@Injectable({ providedIn: 'root' })
export class NotificationsApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBase}/notifications`;

  list(f: InboxFilter): Promise<NotificationPage> {
    const params: Record<string, string> = { state: f.state, page: String(f.page) };
    if (f.source) params['source'] = f.source;
    if (f.pageSize) params['pageSize'] = String(f.pageSize);
    return firstValueFrom(this.http.get<NotificationPage>(this.base, { params }));
  }

  unreadCount(): Promise<{ unread: number }> {
    return firstValueFrom(this.http.get<{ unread: number }>(`${this.base}/unread-count`));
  }

  open(id: string): Promise<{ id: string; link: string }> {
    return firstValueFrom(this.http.post<{ id: string; link: string }>(`${this.base}/${id}/open`, {}));
  }

  change(action: 'read' | 'unread' | 'dismiss', ids: readonly string[] | 'all') {
    return firstValueFrom(
      this.http.post<{ changed: number; unread: number }>(`${this.base}/${action}`, { ids }),
    );
  }

  preferences(): Promise<NotificationPreferences> {
    return firstValueFrom(this.http.get<NotificationPreferences>(`${this.base}/preferences`));
  }

  savePreferences(
    body: {
      types: Record<string, { inApp: boolean; email: EmailChoice }>;
      quietStart: string | null;
      quietEnd: string | null;
    },
    version: number,
  ): Promise<NotificationPreferences> {
    return firstValueFrom(
      this.http.put<NotificationPreferences>(`${this.base}/preferences`, body, {
        headers: { 'If-Match': String(version) },
      }),
    );
  }
}
