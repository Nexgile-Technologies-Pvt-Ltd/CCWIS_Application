import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../../environments/environment';

export interface ConfigurationVersion {
  readonly id: string;
  readonly type: string;
  readonly key: string;
  readonly versionNo: number;
  readonly status: string;
  readonly effectiveFrom: string | null;
}

export interface ChangePackage {
  readonly id: string;
  readonly version: number;
  readonly title: string;
  readonly status: 'draft' | 'submitted' | 'approved' | 'returned' | 'promoted' | 'rolled-back';
  readonly createdBy: string;
  readonly submittedBy: string | null;
  readonly approvedBy: string | null;
  readonly approvalNote: string | null;
  readonly versions: readonly ConfigurationVersion[];
  readonly availableActions: readonly string[];
}

export const CONFIG_TYPES = [
  'code-table',
  'form',
  'workflow',
  'rule',
  'role',
  'case-type',
  'notification',
  'letter',
] as const;

/** Client for /config/change-packages; commands send the version they were based on (If-Match). */
@Injectable({ providedIn: 'root' })
export class ChangePackagesApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBase}/config/change-packages`;

  list(): Promise<ChangePackage[]> {
    return firstValueFrom(this.http.get<ChangePackage[]>(this.base));
  }

  get(id: string): Promise<ChangePackage> {
    return firstValueFrom(this.http.get<ChangePackage>(`${this.base}/${id}`));
  }

  create(title: string): Promise<ChangePackage> {
    return firstValueFrom(this.http.post<ChangePackage>(this.base, { title }));
  }

  addVersion(id: string, type: string, key: string, payload: unknown): Promise<ChangePackage> {
    return firstValueFrom(
      this.http.post<ChangePackage>(`${this.base}/${id}/versions`, { type, key, payload }),
    );
  }

  transition(pkg: ChangePackage, action: string, note?: string): Promise<ChangePackage> {
    return firstValueFrom(
      this.http.post<ChangePackage>(
        `${this.base}/${pkg.id}/transitions/${action}`,
        { note },
        { headers: { 'If-Match': String(pkg.version) } },
      ),
    );
  }
}

/** Status labels in business language with a tone for the status chip (increment 260: own file). */
export { STATUS } from './package-status';

export const ACTION_LABELS: Record<string, string> = {
  submit: 'Submit for approval',
  return: 'Return to author',
  approve: 'Approve',
  promote: 'Make live',
};
