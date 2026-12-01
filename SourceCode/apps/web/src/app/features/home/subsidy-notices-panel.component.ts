import { ChangeDetectionStrategy, Component, computed, inject, type OnInit, signal } from '@angular/core';
import { DataGridComponent, type GridColumn, IconComponent, shortDate } from '@ccwis/design/angular';
import type { SubsidyNotice } from '../../core/api/subsidy-workspace-types';
import { SubsidyNoticesStore } from './subsidy-notices.service';
import { noticeLink, noticeNote, noticeProgram, windowChoices } from './subsidy-notices';

/**
 * Increment 284 (GAP2-2, GAP4-23, ADP4-35 "Adoption/Gap Notification"): the worker's adoption and
 * guardianship notices on the Workspace — agreement ends (the renewal deadline), rate-period ends
 * and lapsed rates, annual reviews due and suspensions not yet decided, for the next N days (the
 * agency's `notice-days`; 30, 60 or 90 to choose), with export. Built from the records only; the
 * panel is hidden while the agency's window has nothing.
 */
@Component({
  selector: 'ccwis-subsidy-notices',
  imports: [DataGridComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (shown(); as v) {
      <section class="ds-card" aria-labelledby="sn-h">
        <header>
          <h2 id="sn-h">
            <ds-icon name="notifications_active" [size]="20" /> Adoption and guardianship notices
          </h2>
          <label class="window"
            >Show the next
            <select (change)="pick($event)">
              @for (d of choices(); track d) {
                <option [value]="d" [selected]="d === v.days">{{ d }} days</option>
              }
            </select>
          </label>
        </header>
        <div class="ds-card-body">
          <ds-data-grid
            caption="Adoption and guardianship notices"
            [columns]="columns"
            [rows]="v.notices"
            [searchable]="false"
            [exportable]="true"
            [initialPageSize]="10"
            [emptyMessage]="'Nothing due in the next ' + v.days + ' days.'"
          />
        </div>
      </section>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-2);
      padding: var(--space-3) var(--space-4);
      border-bottom: 1px solid var(--border);
    }
    h2 {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      margin: 0;
      font-size: var(--text-lg);
    }
    .window {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
      font-size: var(--text-sm);
    }
    select {
      min-height: 2.25rem;
    }
  `,
})
export class SubsidyNoticesPanelComponent implements OnInit {
  private readonly store = inject(SubsidyNoticesStore);
  /** A window the worker chose (the panel stays shown, even when that window is empty). */
  private readonly chosen = signal(false);
  protected readonly shown = computed(() => {
    const v = this.store.view();
    return v && (v.notices.length || this.chosen()) ? v : null;
  });
  protected readonly choices = computed(() => windowChoices(this.store.view()?.defaultDays ?? 30));

  protected readonly columns: GridColumn<SubsidyNotice>[] = [
    {
      key: 'case',
      label: 'Case number',
      value: (n) => n.caseNumber,
      link: (n) => noticeLink(n),
    },
    { key: 'program', label: 'Program', value: (n) => noticeProgram(n) },
    { key: 'note', label: 'Notice', value: (n) => noticeNote(n) },
    {
      key: 'client',
      label: 'Client (person ID)',
      value: (n) => (n.childNumber ? `${n.childName} (${n.childNumber})` : n.childName),
    },
    { key: 'on', label: 'Date', value: (n) => shortDate(n.on), sortValue: (n) => n.on },
    {
      key: 'due',
      label: 'Due status',
      value: (n) => (n.overdue ? 'Overdue' : 'Upcoming'),
      pill: (n) => (n.overdue ? 'warning' : 'info'),
    },
  ];

  ngOnInit(): void {
    void this.store.load();
  }

  protected pick(e: Event): void {
    this.chosen.set(true);
    void this.store.load(Number((e.target as HTMLSelectElement).value));
  }
}
