import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';

/** Increment 275: guardianship (GAP) or adoption assistance. */
export type SubsidyProgram = 'guardianship' | 'adoption';

/** One provider of the agreement (guardian or adoptive parent) with its provider ID. */
export interface SubsidyProvider {
  readonly id: string;
  readonly providerId: string;
  readonly name: string;
}

/** One rate period of the grid (GAP3-12, ADP3-37). */
export interface SubsidyRatePeriod {
  readonly id: string;
  readonly version: number;
  /** incomplete | review | approved | denied */
  readonly status: string;
  /** An approved period sent back with an earlier end (it keeps paying until approved). */
  readonly endEarly: boolean;
  readonly provider: SubsidyProvider | null;
  readonly rateType: string | null;
  readonly transactionOn: string | null;
  readonly beginOn: string;
  readonly endOn: string;
  readonly approvedEndOn: string | null;
  readonly monthlyCents: number;
  readonly dailyCents: number;
  readonly negotiatedOn: string | null;
  readonly approvalOn: string | null;
  readonly rateOverride: boolean;
  readonly capCents: number | null;
  readonly stateOfficeApproved: boolean | null;
  readonly stateOfficeApprovedOn: string | null;
  readonly specialNeeds: boolean | null;
  readonly specialNeedsBasis: string | null;
  readonly relationship: string | null;
  readonly notes: string | null;
  readonly decisionNote: string | null;
  readonly submittedAt: string | null;
  readonly decidedAt: string | null;
  /** Set when this user may decide the period (the case supervisor, not the sender). */
  readonly approval: { readonly id: string; readonly version: number } | null;
}

/** The rail's facts (each null when there is no data). */
export interface SubsidyRateRail {
  readonly current: {
    readonly monthlyCents: number;
    readonly dailyCents: number;
    readonly beginOn: string;
    readonly endOn: string;
    readonly daysLeft: number;
  } | null;
  readonly nextPeriodBy: string | null;
  readonly pending: {
    readonly id: string;
    readonly status: string;
    readonly endEarly: boolean;
    readonly beginOn: string;
    readonly endOn: string;
    readonly monthlyCents: number;
    readonly submittedAt: string | null;
  } | null;
}

/** `GET finance/cases/:caseId/subsidy-rates?childPersonId=&program=`. */
export interface SubsidyRatesView {
  readonly caseId: string;
  readonly caseNumber: string;
  readonly childPersonId: string;
  readonly program: SubsidyProgram;
  /** The family worker may add and change periods. */
  readonly canWork: boolean;
  readonly agreement: {
    readonly id: string;
    readonly status: string;
    readonly agreementType: string | null;
    readonly startOn: string | null;
    readonly endOn: string | null;
    readonly providers: readonly SubsidyProvider[];
  } | null;
  readonly periods: readonly SubsidyRatePeriod[];
  readonly defaults: {
    readonly transactionOn: string;
    readonly beginOn: string;
    readonly endOn: string;
  } | null;
  readonly addBlockedReason: string | null;
  readonly cap: {
    readonly capCents: number | null;
    readonly aboveCap: 'refuse' | 'state-office-approval';
    readonly message: string | null;
  } | null;
  readonly rail: SubsidyRateRail | null;
  /** `finance.subsidy-parameters` the dialog needs: the daily rate (Q9) and the default end. */
  readonly parameters: {
    readonly monthsPerYear: number;
    readonly daysPerYear: number;
    readonly rateMaxDays: number;
    readonly rateDefaultYears: number;
  } | null;
}

/** What "Add subsidy review/rates" sends. */
export interface SubsidyRateBody {
  providerRefId?: string | null;
  rateType?: string | null;
  transactionOn?: string | null;
  beginOn: string;
  endOn: string;
  monthlyCents: number;
  negotiatedOn?: string | null;
  stateOfficeApproved?: boolean | null;
  stateOfficeApprovedOn?: string | null;
  specialNeeds?: boolean | null;
  specialNeedsBasis?: string | null;
  relationship?: string | null;
  notes?: string | null;
}

/** Where an inbox item's rate period lives (the deep link). */
export interface SubsidyRateLocation {
  readonly id: string;
  readonly agreementId: string;
  readonly caseId: string;
  readonly childPersonId: string;
  readonly program: SubsidyProgram;
}

/**
 * Increment 275 (GAP3-10…3-21, ADP3-35…3-42): the rate periods of guardianship and adoption
 * subsidy agreements. A client of its own (CcwisApi is at its size limit); writes send If-Match.
 */
@Injectable({ providedIn: 'root' })
export class SubsidyRateApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBase}/finance`;

  private ifMatch(version: number) {
    return { headers: { 'If-Match': String(version) } };
  }

  forCase(caseId: string, childPersonId: string, program: SubsidyProgram): Promise<SubsidyRatesView> {
    return firstValueFrom(
      this.http.get<SubsidyRatesView>(`${this.base}/cases/${caseId}/subsidy-rates`, {
        params: { childPersonId, program },
      }),
    );
  }

  locate(id: string): Promise<SubsidyRateLocation> {
    return firstValueFrom(this.http.get<SubsidyRateLocation>(`${this.base}/subsidy-rates/${id}`));
  }

  create(agreementId: string, body: SubsidyRateBody): Promise<{ id: string; version: number }> {
    return firstValueFrom(
      this.http.post<{ id: string; version: number }>(
        `${this.base}/subsidy-agreements/${agreementId}/rates`,
        body,
      ),
    );
  }

  update(id: string, body: SubsidyRateBody, version: number): Promise<{ id: string; version: number }> {
    return firstValueFrom(
      this.http.put<{ id: string; version: number }>(
        `${this.base}/subsidy-rates/${id}`,
        body,
        this.ifMatch(version),
      ),
    );
  }

  submit(id: string, version: number): Promise<unknown> {
    return firstValueFrom(
      this.http.post(`${this.base}/subsidy-rates/${id}/transitions/submit`, {}, this.ifMatch(version)),
    );
  }

  endEarly(id: string, body: { endOn: string; notes?: string | null }, version: number): Promise<unknown> {
    return firstValueFrom(
      this.http.post(`${this.base}/subsidy-rates/${id}/transitions/end-early`, body, this.ifMatch(version)),
    );
  }
}
