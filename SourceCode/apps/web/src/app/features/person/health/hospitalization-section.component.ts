import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  type ElementRef,
  inject,
  Injector,
  type OnInit,
  signal,
  viewChild,
} from '@angular/core';
import {
  AlertComponent,
  DataGridComponent,
  type GridColumn,
  IconComponent,
  shortDate,
} from '@ccwis/design/angular';
import { toProblem } from '../../../core/api/api';
import { CodeLabels } from '../../../shared/labels';
import { PROFILE_SECTION } from '../profile-context';
import { HospitalizationFormComponent } from './hospitalization-form.component';
import { HOSPITALIZATION_TABLES, type HospitalizationRow, hospitalizationRows } from './hospitalization-rows';

const yesNo = (v: 'yes' | 'no' | null | undefined) => (v === 'yes' ? 'Yes' : v === 'no' ? 'No' : '—');

/**
 * Increment 230 (OOH-D-46, Q-9): Person profile › Health › Hospitalization. A grid of the child's
 * hospitalizations (ER visit date, admission date, hospital name, type of hospitalization, overstay,
 * discharge date) with View, and "+ Add hospitalization". The rows are the profile's health records
 * of type hospitalization (sensitive: shown only with the sensitive permission). Stays come from an
 * approved hospital living arrangement (increment 229) or are added here.
 */
@Component({
  selector: 'ccwis-hospitalization-section',
  imports: [AlertComponent, DataGridComponent, IconComponent, HospitalizationFormComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let p = ctx.person();
    <section class="ds-card ds-banded section" aria-labelledby="hosp-h">
      <header>
        <h2 id="hosp-h">Hospitalization</h2>
        <span class="ds-muted">Sensitive · views are recorded</span>
      </header>
      <div class="ds-card-body ds-stack">
        @if (problem(); as e) {
          <ds-alert type="error" heading="The code lists did not load"
            ><p>{{ e }}</p></ds-alert
          >
        }
        @if (restricted()) {
          <p class="ds-muted">You do not have access to hospitalizations.</p>
        } @else {
          <ds-data-grid
            caption="Hospitalizations"
            storageKey="person-hospitalizations"
            [columns]="columns"
            [rows]="rows()"
            [searchable]="rows().length > 10"
            [filterable]="false"
            emptyMessage="No hospitalizations recorded. Approved hospital stays appear here, or add one."
          />
          @if (viewing(); as v) {
            <section class="ds-card view" aria-labelledby="hosp-view-h">
              <header>
                <h3 id="hosp-view-h" tabindex="-1" #viewHeading>Hospitalization at {{ v.hospitalName }}</h3>
              </header>
              <div class="ds-detail-groups">
                <section class="ds-detail-group">
                  <h4><ds-icon name="local_hospital" [size]="20" />Hospital stay</h4>
                  <dl class="ds-dl">
                    <dt>ER visit date</dt>
                    <dd>{{ day(v.erVisitOn) }}</dd>
                    <dt>Admission date</dt>
                    <dd>{{ day(v.admittedOn) }}</dd>
                    <dt>Hospital name</dt>
                    <dd>{{ v.hospitalName || '—' }}</dd>
                    <dt>Type of hospitalization</dt>
                    <dd>{{ code('hospitalization-type', v.hospitalizationType) }}</dd>
                    <dt>Reason for hospitalization</dt>
                    <dd>{{ code('hospitalization-reason', v.details?.reason) }}</dd>
                  </dl>
                </section>
                <section class="ds-detail-group">
                  <h4><ds-icon name="schedule" [size]="20" />Overstay</h4>
                  <dl class="ds-dl">
                    <dt>Overstay</dt>
                    <dd>{{ yesNo(v.overstay) }}</dd>
                    @if (v.overstay === 'yes') {
                      <dt>Overstay start date</dt>
                      <dd>{{ day(v.details?.overstayStartOn) }}</dd>
                      <dt>Reason for overstay</dt>
                      <dd>{{ code('overstay-reason', v.details?.overstayReason) }}</dd>
                    }
                  </dl>
                </section>
                <section class="ds-detail-group">
                  <h4><ds-icon name="event" [size]="20" />Discharge</h4>
                  <dl class="ds-dl">
                    <dt>Discharge date</dt>
                    <dd>{{ v.dischargedOn ? day(v.dischargedOn) : 'Not discharged' }}</dd>
                    <dt>Recorded from</dt>
                    <dd>
                      {{
                        v.details?.livingArrangementId
                          ? 'An approved living arrangement'
                          : v.details
                            ? 'The person profile'
                            : 'A health record without hospitalization details'
                      }}
                    </dd>
                    <dt>Description</dt>
                    <dd>{{ v.description || '—' }}</dd>
                  </dl>
                </section>
              </div>
              <button type="button" class="ds-btn" (click)="close()">
                <ds-icon name="close" [size]="18" /> Close the hospitalization
              </button>
            </section>
          }
          @if (canAdd()) {
            @if (adding()) {
              <ccwis-hospitalization-form
                [personId]="p.id"
                (saved)="saved($event)"
                (cancelled)="adding.set(false)"
              />
            } @else {
              <div>
                <button type="button" class="ds-btn" (click)="add()">
                  <ds-icon name="add" [size]="18" /> Add hospitalization
                </button>
              </div>
            }
          }
        }
      </div>
    </section>
  `,
  styles: `
    .view {
      padding: 0.75rem 1rem;
      margin: 0;
    }
    .view h3 {
      margin: 0 0 0.5rem;
      font-size: 1.1rem;
    }
    dl {
      display: grid;
      grid-template-columns: minmax(10rem, auto) 1fr;
      gap: 0.25rem 0.75rem;
      margin: 0 0 0.75rem;
    }
    dt {
      font-weight: 700;
    }
    dd {
      margin: 0;
      overflow-wrap: anywhere;
    }
    @media (max-width: 40rem) {
      dl {
        grid-template-columns: 1fr;
      }
    }
  `,
})
export class HospitalizationSectionComponent implements OnInit {
  protected readonly ctx = inject(PROFILE_SECTION);
  protected readonly codes = inject(CodeLabels);
  private readonly injector = inject(Injector);
  protected readonly problem = signal('');
  protected readonly adding = signal(false);
  protected readonly viewingId = signal<string | null>(null);
  private readonly viewHeading = viewChild<ElementRef<HTMLElement>>('viewHeading');
  protected readonly yesNo = yesNo;

  protected readonly restricted = computed(() => this.ctx.person().sections['health']?.restricted !== false);
  protected readonly rows = computed(() => hospitalizationRows(this.ctx.person().sections['health']));
  protected readonly viewing = computed(() => this.rows().find((r) => r.id === this.viewingId()) ?? null);
  /** Health records are written only with the sensitive permission, as they are read. */
  protected readonly canAdd = computed(() => this.ctx.canEdit() && this.ctx.person().canSeeSensitive);

  protected readonly columns: readonly GridColumn<HospitalizationRow>[] = [
    {
      key: 'erVisitOn',
      label: 'ER visit date',
      value: (r) => this.day(r.erVisitOn),
      sortValue: (r) => r.erVisitOn ?? '',
    },
    {
      key: 'admittedOn',
      label: 'Admission date',
      value: (r) => this.day(r.admittedOn),
      sortValue: (r) => r.admittedOn ?? '',
    },
    { key: 'hospitalName', label: 'Hospital name', value: (r) => r.hospitalName || '—' },
    {
      key: 'hospitalizationType',
      label: 'Type of hospitalization',
      value: (r) => this.code('hospitalization-type', r.hospitalizationType),
    },
    { key: 'overstay', label: 'Overstay', value: (r) => yesNo(r.overstay) },
    {
      key: 'dischargedOn',
      label: 'Discharge date',
      value: (r) => (r.dischargedOn ? this.day(r.dischargedOn) : 'Not discharged'),
      sortValue: (r) => r.dischargedOn ?? '9999',
    },
    {
      key: 'view',
      label: 'Action',
      value: () => '',
      sortable: false,
      filterable: false,
      action: {
        label: () => 'View',
        run: (r) => this.view(r),
        ariaLabel: (r) =>
          `View the hospitalization at ${r.hospitalName || 'the hospital'}${
            r.erVisitOn || r.admittedOn ? `, ${this.day(r.erVisitOn ?? r.admittedOn)}` : ''
          }`,
      },
    },
  ];

  async ngOnInit(): Promise<void> {
    try {
      await this.codes.load(...HOSPITALIZATION_TABLES);
    } catch (err) {
      this.problem.set(toProblem(err).message);
    }
  }

  protected day(v: string | null | undefined): string {
    return v ? shortDate(v) : '—';
  }

  protected code(table: string, key: string | null | undefined): string {
    return key ? this.codes.label(table, key) : '—';
  }

  protected add(): void {
    this.viewingId.set(null);
    this.adding.set(true);
  }

  private view(r: HospitalizationRow): void {
    this.adding.set(false);
    this.viewingId.set(r.id);
    afterNextRender(() => this.viewHeading()?.nativeElement.focus(), { injector: this.injector });
  }

  protected close(): void {
    this.viewingId.set(null);
  }

  protected async saved(message: string): Promise<void> {
    this.adding.set(false);
    await this.ctx.changed(message);
  }
}
