import { inject, Injectable, signal } from '@angular/core';
import { CcwisApi } from '../../core/api/ccwis-api';
import type { SubsidyNotices } from '../../core/api/subsidy-workspace-types';
import { SessionService } from '../../core/session/session.service';

/**
 * Increment 284 (GAP2-2, GAP4-23, ADP4-35): the signed-in worker's adoption and guardianship notices
 * and next annual reviews, read once for the Workspace's notices panel and "My adoption cases".
 * Null until loaded, and when the user does not read subsidy agreements or the read failed (the
 * panels are then hidden).
 */
@Injectable({ providedIn: 'root' })
export class SubsidyNoticesStore {
  private readonly api = inject(CcwisApi);
  private readonly session = inject(SessionService);
  readonly view = signal<SubsidyNotices | null>(null);
  private loading: Promise<void> | null = null;

  /** Reads the notices (the agency's default window without `days`). */
  load(days?: number): Promise<void> {
    if (!this.session.can('finance.agreement.read', 'read')) return Promise.resolve();
    if (days === undefined && this.loading) return this.loading;
    const work = this.api.financeGet<SubsidyNotices>(`subsidy-notices${days ? `?days=${days}` : ''}`).then(
      (v) => this.view.set(v),
      () => this.view.set(null),
    );
    if (days === undefined) this.loading = work;
    return work;
  }
}
