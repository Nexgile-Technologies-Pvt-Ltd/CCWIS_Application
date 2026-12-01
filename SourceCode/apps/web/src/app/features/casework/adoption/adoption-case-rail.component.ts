import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { SectionCardComponent, shortDate, shortDateTime } from '@ccwis/design/angular';
import type { AdoptionAgreementList } from '../../../core/api/adoption-subsidy-types';
import { CcwisApi, type ServiceCaseView } from '../../../core/api/ccwis-api';
import type { SubsidyPending } from '../../../core/api/subsidy-workspace-types';
import { CodeLabels } from '../../../shared/labels';
import { SubsidyChangeRailComponent } from '../../finance/subsidy-change-rail.component';
import { SubsidyRateRailComponent } from '../../finance/subsidy-rate-rail.component';
import { SubsidyReviewRailComponent } from '../../finance/subsidy-review-rail.component';
import { SubsidySuspensionRailComponent } from '../../finance/subsidy-suspension-rail.component';
import { adoptionCaseChild, type AgreementDocumentsSub } from './adoption-case-agreement';
import { subsidyStatus } from './adoption-subsidy';

const PENDING_LABEL: Readonly<Record<SubsidyPending['items'][number]['kind'], string>> = {
  agreement: 'Adoption subsidy agreement',
  rate: 'Rate period',
  review: 'Annual review',
  suspension: 'Suspension of payments',
  extension: 'Extension of the agreement',
  switch: 'Switch of the adoptive parent',
};

/**
 * Increment 284 (ADP4-36…4-39): the adoption case's right rail, from real data only — the adoption
 * subsidy agreement (status, start and end, type), the subsidy records waiting for the supervisor,
 * and the reused rail widgets of the current rate, the next annual review, the suspension and the
 * agreement changes. Each links to its Agreement documents tab; a card without data is hidden.
 */
@Component({
  selector: 'ccwis-adoption-case-rail',
  imports: [
    RouterLink,
    SectionCardComponent,
    SubsidyRateRailComponent,
    SubsidyReviewRailComponent,
    SubsidySuspensionRailComponent,
    SubsidyChangeRailComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let c = case();
    @if (child(); as child) {
      @if (agreement(); as a) {
        <ds-section-card heading="Adoption subsidy agreement" dense>
          <dl class="ds-dl">
            <dt>Approval status</dt>
            <dd>{{ status(a.status) }}</dd>
            <dt>Agreement</dt>
            <dd>
              {{ a.startOn ? date(a.startOn) : 'No start date' }} to {{ a.endOn ? date(a.endOn) : '—' }}
            </dd>
            @if (a.agreementType) {
              <dt>Type</dt>
              <dd>{{ codes.label('subsidy-agreement-type', a.agreementType) }}</dd>
            }
          </dl>
          <a [routerLink]="link('agreement')">Open the agreement</a>
        </ds-section-card>
      }
      @if (pending().length) {
        <ds-section-card heading="Pending approvals" dense [count]="pending().length">
          <ul class="plain">
            @for (p of pending(); track p.id) {
              <li>
                <a [routerLink]="link($any(p.sub))"
                  >{{ label[p.kind] }}{{ p.on ? ' · ' + date(p.on) : '' }}</a
                >
                <span class="ds-muted">{{
                  p.sentAt ? 'Sent ' + when(p.sentAt) : 'Waiting for the supervisor'
                }}</span>
              </li>
            }
          </ul>
        </ds-section-card>
      }
      <ccwis-subsidy-rate-rail
        [caseId]="c.id"
        [childPersonId]="child"
        program="adoption"
        [stamp]="c"
        [link]="link('rates')"
      />
      <ccwis-subsidy-review-rail
        [caseId]="c.id"
        [childPersonId]="child"
        program="adoption"
        [stamp]="c"
        [link]="link('reviews')"
      />
      <ccwis-subsidy-suspension-rail
        [caseId]="c.id"
        [childPersonId]="child"
        program="adoption"
        [stamp]="c"
        [link]="link('suspensions')"
      />
      <ccwis-subsidy-change-rail
        [caseId]="c.id"
        [childPersonId]="child"
        program="adoption"
        [stamp]="c"
        [link]="link('changes')"
      />
    }
  `,
  styles: `
    :host {
      display: contents;
    }
    .plain {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: var(--space-2);
    }
    .plain li {
      display: grid;
    }
  `,
})
export class AdoptionCaseRailComponent {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly case = input.required<ServiceCaseView>();

  protected readonly child = computed(() => adoptionCaseChild(this.case()));
  private readonly list = signal<AdoptionAgreementList | null>(null);
  protected readonly pending = signal<SubsidyPending['items']>([]);
  protected readonly agreement = computed(() => {
    const rows = this.list()?.agreements ?? [];
    return rows.find((a) => a.status !== 'denied') ?? null;
  });
  protected readonly label = PENDING_LABEL;
  protected readonly status = subsidyStatus;
  protected readonly date = shortDate;
  protected readonly when = shortDateTime;

  constructor() {
    void this.codes.load('subsidy-agreement-type').catch(() => undefined);
    effect(() => {
      const c = this.case();
      const child = this.child();
      untracked(() => void (child ? this.load(c.id, child) : undefined));
    });
  }

  protected link(sub: AgreementDocumentsSub): string[] {
    return ['/app/casework/cases', this.case().id, 'agreement-documents', sub];
  }

  /** The rail is a convenience: a failed read hides its cards (the tab shows the problem). */
  private async load(caseId: string, child: string): Promise<void> {
    const q = `childPersonId=${child}`;
    const [list, pending] = await Promise.all([
      this.api
        .financeGet<AdoptionAgreementList>(`cases/${caseId}/adoption-subsidy-agreements?${q}`)
        .catch(() => null),
      this.api.financeGet<SubsidyPending>(`cases/${caseId}/subsidy-pending?${q}`).catch(() => null),
    ]);
    this.list.set(list);
    this.pending.set(pending?.items ?? []);
  }
}
