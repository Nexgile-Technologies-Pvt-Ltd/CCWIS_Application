import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../../environments/environment';

/** A CCWIS Field device as `GET /mobile/admin/devices` lists it (C12). */
export interface DeviceRow {
  readonly deviceId: string;
  readonly userId: string;
  readonly workerName: string | null;
  readonly platform: string;
  readonly osVersion: string;
  readonly appVersion: string;
  readonly model: string | null;
  readonly status: 'active' | 'revoked' | 'wipe';
  readonly pendingCount: number;
  readonly registeredAt: string;
  readonly lastContactAt: string;
  readonly version: number;
}

/** What a supervisor recorded about a queued item (technical documentation §7; C17 for `reviewed`). */
export type Resolution = 'reassigned' | 'recorded' | 'filed' | 'reviewed';

/** An item of the sync exception queue (`GET /mobile/admin/exceptions`, C12). */
export interface ExceptionRow {
  readonly id: string;
  readonly reason: string;
  readonly commandType: string;
  readonly caseKind: 'cps' | 'service' | null;
  readonly caseId: string | null;
  readonly workerName: string | null;
  readonly deviceId: string;
  readonly queuedAt: string;
  /** Whether this user may read the queued copy (the case's supervisor). */
  readonly readable: boolean;
  readonly supervisorAction: Resolution | null;
  readonly resolvedAt: string | null;
  readonly resolvedByName: string | null;
}

/** One item with the queued copy, for the case's supervisor. */
export interface ExceptionDetail extends ExceptionRow {
  readonly item: {
    readonly type: string;
    readonly recordId: string | null;
    readonly capturedAt: string | null;
    readonly payload: unknown;
  } | null;
}

/** CCWIS Field administration in the web app (C12): devices and the sync exception queue. */
@Injectable({ providedIn: 'root' })
export class MobileAdminApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBase}/mobile/admin`;

  async devices(): Promise<DeviceRow[]> {
    return (await firstValueFrom(this.http.get<{ devices: DeviceRow[] }>(`${this.base}/devices`))).devices;
  }

  setStatus(deviceId: string, action: 'revoke' | 'wipe'): Promise<DeviceRow> {
    return firstValueFrom(this.http.post<DeviceRow>(`${this.base}/devices/${deviceId}/${action}`, {}));
  }

  async exceptions(state: 'open' | 'resolved'): Promise<ExceptionRow[]> {
    const url = `${this.base}/exceptions?state=${state}`;
    return (await firstValueFrom(this.http.get<{ items: ExceptionRow[] }>(url))).items;
  }

  exception(id: string): Promise<ExceptionDetail> {
    return firstValueFrom(this.http.get<ExceptionDetail>(`${this.base}/exceptions/${id}`));
  }

  resolve(id: string, action: Resolution, note: string): Promise<ExceptionRow> {
    const body = { action, note: note.trim() || null };
    return firstValueFrom(this.http.post<ExceptionRow>(`${this.base}/exceptions/${id}/resolve`, body));
  }
}
