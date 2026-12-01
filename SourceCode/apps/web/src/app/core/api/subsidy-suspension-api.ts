import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import type { SubsidyProgram } from './subsidy-rate-api';

/** One suspension of the grid (GAP4-7, GAP4-9, GAP4-36). */
export interface SubsidySuspension {
  readonly id: string;
  readonly version: number;
  /** incomplete | review | approved | denied */
  readonly status: string;
  /** system | worker */
  readonly source: string;
  /** Code value of `subsidy-suspension-reason`. */
  readonly reason: string;
  /** The requested dates (what the worker sent). */
  readonly fromOn: string;
  readonly toOn: string | null;
  /** The dates in force (only these stop payments, Q11). */
  readonly approvedFromOn: string | null;
  readonly approvedToOn: string | null;
  readonly notes: string | null;
  /** A change of an approved suspension waiting for the supervisor. */
  readonly change: boolean;
  /** The worker may change it (not with the supervisor; not ended and approved). */
  readonly editable: boolean;
  readonly decisionNote: string | null;
  readonly submittedAt: string | null;
  readonly decidedAt: string | null;
  /** Set when this user may decide it (the case supervisor, not the sender). */
  readonly approval: { readonly id: string; readonly version: number } | null;
}

/** The rail's facts (each null when there is no data). */
export interface SubsidySuspensionRail {
  readonly active: {
    readonly id: string;
    readonly fromOn: string;
    readonly toOn: string | null;
    readonly days: number;
  } | null;
  readonly upcoming: { readonly id: string; readonly fromOn: string } | null;
  readonly pending: {
    readonly id: string;
    readonly fromOn: string;
    readonly toOn: string | null;
    readonly change: boolean;
    readonly submittedAt: string | null;
  } | null;
}

/** `GET finance/cases/:caseId/subsidy-suspensions?childPersonId=&program=`. */
export interface SubsidySuspensionsView {
  readonly caseId: string;
  readonly caseNumber: string;
  readonly childPersonId: string;
  readonly program: SubsidyProgram;
  /** The family worker may add and change suspensions (the agreement is approved). */
  readonly canWork: boolean;
  /** The reason only the system enters ("…(system generated)"). */
  readonly systemReason: string;
  readonly agreement: {
    readonly id: string;
    readonly status: string;
    readonly startOn: string | null;
    readonly endOn: string | null;
  } | null;
  readonly suspensions: readonly SubsidySuspension[];
  readonly addBlockedReason: string | null;
  readonly rail: SubsidySuspensionRail | null;
}

/** What "Suspension details" sends. */
export interface SubsidySuspensionBody {
  reason: string;
  fromOn: string;
  toOn?: string | null;
  notes?: string | null;
}

/** Where an inbox item's suspension lives (the deep link). */
export interface SubsidySuspensionLocation {
  readonly id: string;
  readonly agreementId: string;
  readonly caseId: string;
  readonly childPersonId: string;
  readonly program: SubsidyProgram;
}

/**
 * Increment 278 (GAP4-7…4-12, GAP4-33…4-36): the suspensions of payments of guardianship and
 * adoption subsidy agreements. A client of its own (CcwisApi is at its size limit); a change sends
 * If-Match. Saving sends the suspension for approval (the video's SUBMIT FOR APPROVAL).
 */
@Injectable({ providedIn: 'root' })
export class SubsidySuspensionApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBase}/finance`;

  forCase(caseId: string, childPersonId: string, program: SubsidyProgram): Promise<SubsidySuspensionsView> {
    return firstValueFrom(
      this.http.get<SubsidySuspensionsView>(`${this.base}/cases/${caseId}/subsidy-suspensions`, {
        params: { childPersonId, program },
      }),
    );
  }

  locate(id: string): Promise<SubsidySuspensionLocation> {
    return firstValueFrom(this.http.get<SubsidySuspensionLocation>(`${this.base}/subsidy-suspensions/${id}`));
  }

  create(agreementId: string, body: SubsidySuspensionBody): Promise<{ id: string; version: number }> {
    return firstValueFrom(
      this.http.post<{ id: string; version: number }>(
        `${this.base}/subsidy-agreements/${agreementId}/suspensions`,
        body,
      ),
    );
  }

  change(id: string, body: SubsidySuspensionBody, version: number): Promise<{ id: string; version: number }> {
    return firstValueFrom(
      this.http.put<{ id: string; version: number }>(`${this.base}/subsidy-suspensions/${id}`, body, {
        headers: { 'If-Match': String(version) },
      }),
    );
  }
}
