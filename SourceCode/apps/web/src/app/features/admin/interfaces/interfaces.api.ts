import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../../environments/environment';

/** Increment 166: an adapter of the catalogue with the agency's configuration and its health. */
export interface SettingField {
  readonly key: string;
  readonly label: string;
  readonly type: 'text' | 'boolean' | 'integer' | 'secret-ref';
  readonly required: boolean;
  readonly min?: number;
  readonly max?: number;
}
export interface AdapterConfig {
  readonly id: string;
  readonly version: number;
  readonly enabled: boolean;
  readonly enabledAt: string | null;
  readonly trigger: 'event' | 'schedule';
  readonly everyMinutes: number | null;
  readonly mappingVersion: number;
  readonly transport: string;
  readonly endpointName: string;
  readonly settings: Readonly<Record<string, unknown>>;
  readonly updatedAt: string;
}
export interface AdapterRow {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly direction: 'outbound' | 'inbound' | 'both';
  readonly cite: string;
  readonly consumes: readonly string[];
  readonly transports: readonly string[];
  readonly mappings: readonly {
    version: number;
    fields: readonly { from: string; to: string; required: boolean }[];
  }[];
  readonly settings: readonly SettingField[];
  readonly inbound: {
    messageType: string;
    owner: string;
    fields: readonly { key: string; type: string }[];
  } | null;
  readonly config: AdapterConfig | null;
  readonly health: 'Healthy' | 'Degraded' | 'Failed' | 'Disabled';
  readonly counts: { pending: number; retrying: number; deadLettered: number; delivered: number };
  readonly lastActivityAt: string | null;
}
export interface ConfigInput {
  readonly enabled: boolean;
  readonly trigger: 'event' | 'schedule';
  readonly everyMinutes: number | null;
  readonly mappingVersion: number;
  readonly transport: string;
  readonly endpointName: string;
  readonly settings: Record<string, unknown>;
}
/** A row of the exchange log: facts, the payload's hash and size, never the payload. */
export interface ExchangeMessage {
  readonly id: string;
  readonly version: number;
  readonly adapterId: string;
  readonly direction: 'outbound' | 'inbound';
  readonly status: string;
  readonly eventName: string | null;
  readonly attempts: number;
  readonly nextAttemptAt: string | null;
  readonly lastError: string | null;
  readonly deadLetterReason: string | null;
  readonly payloadSha256: string | null;
  readonly payloadBytes: number | null;
  readonly destinationRef: string | null;
  readonly deliveredAt: string | null;
  readonly replayCount: number;
  readonly createdAt: string;
  readonly canReplay: boolean;
}
export interface LogFilters {
  adapterId: string;
  status: string;
  direction: string;
  from: string;
  to: string;
}

export const MESSAGE_STATUS: Readonly<Record<string, string>> = {
  pending: 'Waiting',
  sending: 'Sending',
  retrying: 'Retrying',
  delivered: 'Delivered',
  'dead-lettered': 'Dead letter',
  rejected: 'Refused',
  'handed-off': 'Received',
};

/** The interface and integration monitor (increment 166). */
@Injectable({ providedIn: 'root' })
export class InterfacesApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBase}/interfaces`;

  adapters = () => firstValueFrom(this.http.get<AdapterRow[]>(`${this.base}/adapters`));
  save = (adapterId: string, body: ConfigInput, version: number) =>
    firstValueFrom(
      this.http.put<AdapterConfig>(`${this.base}/adapters/${adapterId}/config`, body, {
        headers: { 'If-Match': String(version) },
      }),
    );
  messages = (f: LogFilters) => {
    const params = Object.fromEntries(Object.entries(f).filter(([, v]) => v !== ''));
    return firstValueFrom(this.http.get<ExchangeMessage[]>(`${this.base}/messages`, { params }));
  };
  replay = (m: ExchangeMessage, reason: string) =>
    firstValueFrom(
      this.http.post<ExchangeMessage>(
        `${this.base}/messages/${m.id}/replay`,
        { reason },
        { headers: { 'If-Match': String(m.version) } },
      ),
    );
}
