import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { shortDate } from '@ccwis/design/angular';
import type { RemovalView, ServiceCaseView } from '../../core/api/ccwis-api';
import { ApprovalTrailComponent } from '../../shared/approval-trail.component';
import { CodeLabels, statusOf } from '../../shared/labels';
import { PlacementActionsComponent } from './placement-actions.component';
import { type PlacementGridRow, placementGridRows } from './removal-workspace';

/**
 * Increment 228 (OOH-D-33, OOH-D-32; spec part B, B6 "Placement grid"): one grid per child holding
 * its placements and living arrangements, TYPE / NAME / ADDRESS / START DATE / END DATE / STATUS /
 * ACTION. The row's action opens its details: the placement actions (exit, edit, void, send again)
 * and the record's approval trail (231). A living arrangement shows its trail; it is changed and
 * ended in the living arrangements section (229).
 */
@Component({
  selector: 'ccwis-child-placements',
  imports: [ApprovalTrailComponent, PlacementActionsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="table-wrap" tabindex="0" role="region" [attr.aria-label]="caption()">
      <table class="grid">
        <caption>
          {{
            caption()
          }}
        </caption>
        <thead>
          <tr>
            <th scope="col">Type</th>
            <th scope="col">Name</th>
            <th scope="col">Address</th>
            <th scope="col">Start date</th>
            <th scope="col">End date</th>
            <th scope="col">Status</th>
            <th scope="col">Action</th>
          </tr>
        </thead>
        <tbody>
          @for (r of rows(); track r.id) {
            <tr>
              <td>{{ r.type }}</td>
              <td>{{ r.name || '—' }}</td>
              <td>{{ r.address || '—' }}</td>
              <td>{{ date(r.startAt) }}</td>
              <td>
                {{ r.endAt ? date(r.endAt) : '—' }}
                @if (r.placement?.endReason; as why) {
                  ({{ codes.label('placement-end-reason', why) }})
                }
              </td>
              <td>
                <span [class]="'ds-pill tone-' + tone(r)">{{ r.statusLabel }}</span>
              </td>
              <td>
                <button
                  type="button"
                  class="ds-btn small"
                  [attr.aria-expanded]="open() === r.id"
                  [attr.aria-controls]="open() === r.id ? panelId(r) : null"
                  (click)="toggle(r.id)"
                >
                  {{ open() === r.id ? 'Hide' : 'View' }}<span class="sr-only"> {{ rowName(r) }}</span>
                </button>
              </td>
            </tr>
          } @empty {
            <tr>
              <td colspan="7" class="ds-muted">No placement or living arrangement yet.</td>
            </tr>
          }
        </tbody>
      </table>
    </div>
    @for (r of rows(); track r.id) {
      @if (open() === r.id) {
        <section class="details" [id]="panelId(r)" [attr.aria-label]="'Details: ' + rowName(r)">
          @if (r.placement; as p) {
            @if (p.status !== 'declined' && p.status !== 'voided') {
              <ccwis-placement-actions
                [placement]="p"
                [canWork]="canWork() && workable(r.removal)"
                [openArrangements]="openArrangements(r.removal)"
                (changed)="changed.emit($event)"
                (courtRequested)="courtRequested.emit(childPersonId())"
              />
            }
            <ccwis-approval-trail
              subjectType="casework.placement"
              [subjectId]="p.id"
              [caption]="'Approval trail of ' + rowName(r)"
              [reload]="p.version ?? 0"
            />
          } @else if (r.arrangement; as a) {
            <p class="ds-hint">Change or end a living arrangement under Living arrangements below.</p>
            <ccwis-approval-trail
              subjectType="casework.living-arrangement"
              [subjectId]="a.id"
              [caption]="'Approval trail of ' + rowName(r)"
              [reload]="a.version"
            />
          }
        </section>
      }
    }
  `,
  styles: `
    .grid {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.9rem;
    }
    .grid caption {
      text-align: left;
      font-weight: 700;
      padding-bottom: 0.3rem;
    }
    .grid th,
    .grid td {
      text-align: left;
      padding: 0.4rem 0.5rem;
      border-bottom: 1px solid var(--border);
      vertical-align: top;
    }
    .details {
      border-left: 3px solid var(--primary);
      padding: 0.25rem 0 0.25rem 0.75rem;
      margin: 0 0 1rem;
      min-width: 0;
    }
  `,
  styleUrl: './removals-section.component.css',
})
export class ChildPlacementsComponent {
  protected readonly codes = inject(CodeLabels);
  readonly case = input.required<ServiceCaseView>();
  readonly childPersonId = input.required<string>();
  readonly childName = input.required<string>();
  readonly canWork = input(false);
  /** Increment 266: the worker chose to update the legal information of this child in Court. */
  readonly courtRequested = output<string>();
  readonly changed = output<string>();

  protected readonly date = shortDate;
  /** Increment 254 (look kit): the status pill's tone, from the placement or arrangement status. */
  protected tone(r: PlacementGridRow): string {
    return statusOf(r.placement?.status ?? r.arrangement?.status ?? '').tone;
  }
  protected readonly open = signal<string | null>(null);
  protected readonly caption = computed(() => `Placements and living arrangements of ${this.childName()}`);
  protected readonly rows = computed(() =>
    placementGridRows(this.case(), this.childPersonId(), {
      placement: (p) =>
        'Placement · ' +
        (p.details?.structure
          ? this.codes.label('placement-structure', p.details.structure)
          : this.codes.label('placement-setting', p.setting)),
      arrangement: (a) => 'Living arrangement · ' + this.codes.label('living-arrangement-type', a.type),
    }),
  );

  protected toggle(id: string): void {
    this.open.update((o) => (o === id ? null : id));
  }

  protected panelId(r: PlacementGridRow): string {
    return `cp-${r.kind}-${r.id}`;
  }

  protected rowName(r: PlacementGridRow): string {
    return `${r.type}${r.name ? ' with ' + r.name : ''}, from ${this.date(r.startAt)}`;
  }

  /** Placement actions wait for an approved removal (as before the split). */
  protected workable(r: RemovalView | null): boolean {
    return !!r && r.status !== 'draft' && r.status !== 'submitted';
  }

  /** Increment 184 (OOH-42): the removal's open living arrangements, named for the exit warning. */
  protected openArrangements(r: RemovalView | null): string[] {
    return (r?.livingArrangements ?? [])
      .filter((a) => !a.endAt && a.status !== 'returned')
      .map((a) => this.codes.label('living-arrangement-type', a.type));
  }
}
