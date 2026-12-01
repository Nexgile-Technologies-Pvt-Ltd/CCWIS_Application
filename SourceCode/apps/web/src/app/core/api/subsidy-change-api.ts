import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import type { SubsidyProgram } from './subsidy-rate-api';

/** A guardian's or adoptive parent's provider record. */
export interface SubsidyChangeProvider {
  readonly id: string;
  /** The provider ID shown on screen. */
  readonly providerId: string;
  readonly name: string;
}

/** One request of the grid (a switch or an extension). */
export interface SubsidyChange {
  readonly id: string;
  readonly version: number;
  /** switch-payee | extension */
  readonly kind: string;
  /** incomplete | review | approved | denied */
  readonly status: string;
  readonly effectiveOn: string;
  readonly from: SubsidyChangeProvider | null;
  readonly to: SubsidyChangeProvider | null;
  readonly extendTo: string | null;
  /** Switch: code value of `subsidy-switch-reason`; extension: the worker's words. */
  readonly reason: string | null;
  readonly notes: string | null;
  /** The rate period an approved switch ended. */
  readonly ratePeriodId: string | null;
  readonly decisionNote: string | null;
  readonly submittedAt: string | null;
  readonly decidedAt: string | null;
  /** Set when this user may decide it (the case supervisor, not the sender). */
  readonly approval: { readonly id: string; readonly version: number } | null;
}

/** The rail's facts (each null when there is no data). */
export interface SubsidyChangeRail {
  readonly extendedTo: string | null;
  readonly originalEndOn: string | null;
  readonly lastSwitchOn: string | null;
  readonly pending: {
    readonly id: string;
    readonly kind: string;
    readonly effectiveOn: string;
    readonly extendTo: string | null;
    readonly submittedAt: string | null;
  } | null;
}

/** `GET finance/cases/:caseId/subsidy-changes?childPersonId=&program=`. */
export interface SubsidyChangesView {
  readonly caseId: string;
  readonly caseNumber: string;
  readonly childPersonId: string;
  readonly program: SubsidyProgram;
  /** The family worker may request changes (the agreement is approved). */
  readonly canWork: boolean;
  /** The yearly redetermination of an extension past 18. */
  readonly redetermination: string;
  readonly agreement: {
    readonly id: string;
    readonly status: string;
    readonly startOn: string | null;
    /** The end in force (an approved extension's end, else the 18th birthday). */
    readonly endOn: string | null;
    readonly originalEndOn: string | null;
    readonly extendedTo: string | null;
    /** The day before the birthday at the maximum age (21). */
    readonly latestExtensionEnd: string | null;
    readonly maxExtendedAge: number;
    readonly primary: SubsidyChangeProvider | null;
    readonly secondary: SubsidyChangeProvider | null;
    readonly switchAllowed: boolean;
    readonly switchBlockedReason: string | null;
  } | null;
  readonly changes: readonly SubsidyChange[];
  /** Why no change can be requested now. */
  readonly blockedReason: string | null;
  /** After an approved switch: the new primary's rate period still to add. */
  readonly nextRate: { readonly beginOn: string; readonly provider: SubsidyChangeProvider | null } | null;
  readonly rail: SubsidyChangeRail | null;
}

export interface SubsidySwitchBody {
  effectiveOn: string;
  reason: string;
  notes?: string | null;
  toProviderRefId?: string | null;
}

export interface SubsidyExtensionBody {
  extendTo: string;
  reason?: string | null;
  notes?: string | null;
}

/** Where an inbox item's change lives (the deep link). */
export interface SubsidyChangeLocation {
  readonly id: string;
  readonly agreementId: string;
  readonly caseId: string;
  readonly childPersonId: string;
  readonly program: SubsidyProgram;
}

/**
 * Increment 279: the agreement changes of guardianship and adoption subsidy agreements (switch the
 * guardian or adoptive parent; extension past 18). A client of its own (CcwisApi is at its size
 * limit). Each request is sent for approval as it is saved.
 */
@Injectable({ providedIn: 'root' })
export class SubsidyChangeApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBase}/finance`;

  forCase(caseId: string, childPersonId: string, program: SubsidyProgram): Promise<SubsidyChangesView> {
    return firstValueFrom(
      this.http.get<SubsidyChangesView>(`${this.base}/cases/${caseId}/subsidy-changes`, {
        params: { childPersonId, program },
      }),
    );
  }

  locate(id: string): Promise<SubsidyChangeLocation> {
    return firstValueFrom(this.http.get<SubsidyChangeLocation>(`${this.base}/subsidy-changes/${id}`));
  }

  requestSwitch(agreementId: string, body: SubsidySwitchBody): Promise<{ id: string }> {
    return firstValueFrom(
      this.http.post<{ id: string }>(`${this.base}/subsidy-agreements/${agreementId}/switches`, body),
    );
  }

  requestExtension(agreementId: string, body: SubsidyExtensionBody): Promise<{ id: string }> {
    return firstValueFrom(
      this.http.post<{ id: string }>(`${this.base}/subsidy-agreements/${agreementId}/extensions`, body),
    );
  }
}
