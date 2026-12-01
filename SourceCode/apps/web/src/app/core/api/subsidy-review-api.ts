import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import type { AgreementSignature, AgreementSignatureInput, AgreementSigner } from './subsidy-agreement-types';
import type { SubsidyProgram } from './subsidy-rate-api';

/** One Yes/No question of the program's annual review form (GAP4-38; adoption Q7). */
export interface SubsidyReviewQuestion {
  readonly key: string;
  readonly label: string;
  readonly options: readonly { readonly key: string; readonly label: string }[];
}

/** One row of the Reviews grid (GAP4-37, GAP4-41) with its saved form. */
export interface SubsidyAnnualReview {
  readonly id: string;
  readonly version: number;
  /** incomplete | review | approved | denied */
  readonly status: string;
  readonly reviewOn: string;
  readonly formKey: string;
  readonly formVersion: number;
  readonly questions: readonly SubsidyReviewQuestion[];
  readonly answers: Readonly<Record<string, unknown>>;
  readonly completed: boolean;
  readonly signer1SignedOn: string | null;
  readonly signer2SignedOn: string | null;
  readonly directorSignedOn: string | null;
  readonly signatures: Partial<Record<AgreementSigner, AgreementSignature>>;
  readonly decisionNote: string | null;
  readonly submittedAt: string | null;
  readonly decidedAt: string | null;
  /** What the guard `answers-complete` still misses (empty once it can be sent). */
  readonly missing: readonly string[];
  /** Set when this user may decide the review (the case supervisor, not the sender). */
  readonly approval: { readonly id: string; readonly version: number } | null;
}

/** The rail's facts (each null when there is no data). */
export interface SubsidyReviewRail {
  readonly nextDueOn: string | null;
  readonly overdue: boolean;
  readonly last: {
    readonly reviewOn: string;
    readonly status: string;
    readonly decidedAt: string | null;
  } | null;
  readonly pending: {
    readonly id: string;
    readonly reviewOn: string;
    readonly status: string;
    readonly submittedAt: string | null;
  } | null;
}

/** `GET finance/cases/:caseId/subsidy-reviews?childPersonId=&program=`. */
export interface SubsidyReviewsView {
  readonly caseId: string;
  readonly caseNumber: string;
  readonly childPersonId: string;
  readonly program: SubsidyProgram;
  readonly canWork: boolean;
  readonly form: {
    readonly key: string;
    readonly version: number;
    readonly questions: readonly SubsidyReviewQuestion[];
  };
  readonly agreement: {
    readonly id: string;
    readonly status: string;
    readonly startOn: string | null;
    readonly endOn: string | null;
  } | null;
  readonly reviews: readonly SubsidyAnnualReview[];
  readonly defaults: { readonly reviewOn: string } | null;
  readonly addBlockedReason: string | null;
  readonly rail: SubsidyReviewRail | null;
}

/** What the annual review form sends. */
export interface SubsidyReviewBody {
  reviewOn: string;
  answers?: Record<string, string | null>;
  completed?: boolean;
  signer1SignedOn?: string | null;
  signer2SignedOn?: string | null;
  directorSignedOn?: string | null;
  signatures?: Partial<Record<AgreementSigner, AgreementSignatureInput>>;
}

export interface SubsidyReviewLocation {
  readonly id: string;
  readonly agreementId: string;
  readonly caseId: string;
  readonly childPersonId: string;
  readonly program: SubsidyProgram;
}

/**
 * Increment 277 (GAP3-22, GAP4-37…4-41, ADP4-38): the annual reviews of guardianship and adoption
 * subsidy agreements. A client of its own (CcwisApi is at its size limit); writes send If-Match.
 */
@Injectable({ providedIn: 'root' })
export class SubsidyReviewApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBase}/finance`;

  private ifMatch(version: number) {
    return { headers: { 'If-Match': String(version) } };
  }

  forCase(caseId: string, childPersonId: string, program: SubsidyProgram): Promise<SubsidyReviewsView> {
    return firstValueFrom(
      this.http.get<SubsidyReviewsView>(`${this.base}/cases/${caseId}/subsidy-reviews`, {
        params: { childPersonId, program },
      }),
    );
  }

  locate(id: string): Promise<SubsidyReviewLocation> {
    return firstValueFrom(this.http.get<SubsidyReviewLocation>(`${this.base}/subsidy-reviews/${id}`));
  }

  create(agreementId: string, body: SubsidyReviewBody): Promise<{ id: string; version: number }> {
    return firstValueFrom(
      this.http.post<{ id: string; version: number }>(
        `${this.base}/subsidy-agreements/${agreementId}/reviews`,
        body,
      ),
    );
  }

  update(id: string, body: SubsidyReviewBody, version: number): Promise<{ id: string; version: number }> {
    return firstValueFrom(
      this.http.put<{ id: string; version: number }>(
        `${this.base}/subsidy-reviews/${id}`,
        body,
        this.ifMatch(version),
      ),
    );
  }

  submit(id: string, version: number): Promise<unknown> {
    return firstValueFrom(
      this.http.post(`${this.base}/subsidy-reviews/${id}/transitions/submit`, {}, this.ifMatch(version)),
    );
  }
}
