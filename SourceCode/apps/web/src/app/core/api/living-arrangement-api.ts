import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import type { ApprovalDecisionResult, HealthPassportBody, HealthPassportView } from './health-passport-types';
import type { LivingArrangementView } from './removal-types';

/**
 * Increment 229 (OOH-D-42, OOH-D-47; spec part B, B7): correcting and resending living
 * arrangements, the health passport, and an approval decision with the information the approver
 * is given. A client of its own (CcwisApi is at its size limit); writes send If-Match where the
 * server checks the version.
 */
@Injectable({ providedIn: 'root' })
export class LivingArrangementApi {
  private readonly http = inject(HttpClient);
  private readonly base = environment.apiBase;

  private ifMatch(version: number) {
    return { headers: { 'If-Match': String(version) } };
  }

  /** Correct a living arrangement in Review or returned. */
  edit(id: string, body: unknown, version: number): Promise<LivingArrangementView> {
    return firstValueFrom(
      this.http.put<LivingArrangementView>(
        `${this.base}/casework/living-arrangements/${id}`,
        body,
        this.ifMatch(version),
      ),
    );
  }

  /** Send a returned living arrangement to the supervisor again. */
  resubmit(id: string, version: number): Promise<LivingArrangementView> {
    return firstValueFrom(
      this.http.post<LivingArrangementView>(
        `${this.base}/casework/living-arrangements/${id}/resubmit`,
        {},
        this.ifMatch(version),
      ),
    );
  }

  /** The health passport answers of a service case. */
  healthPassports(caseId: string): Promise<HealthPassportView[]> {
    return firstValueFrom(
      this.http.get<HealthPassportView[]>(`${this.base}/casework/cases/${caseId}/health-passports`),
    );
  }

  recordHealthPassport(caseId: string, body: HealthPassportBody): Promise<HealthPassportView> {
    return firstValueFrom(
      this.http.post<HealthPassportView>(`${this.base}/casework/cases/${caseId}/health-passports`, body),
    );
  }

  /** An approval decision with the record type's information message (OOH-D-47). */
  decide(
    a: { readonly id: string; readonly version: number },
    decision: 'approve' | 'return',
    note?: string,
  ): Promise<ApprovalDecisionResult> {
    return firstValueFrom(
      this.http.post<ApprovalDecisionResult>(
        `${this.base}/work/approvals/${a.id}/decide`,
        { decision, note },
        this.ifMatch(a.version),
      ),
    );
  }
}
