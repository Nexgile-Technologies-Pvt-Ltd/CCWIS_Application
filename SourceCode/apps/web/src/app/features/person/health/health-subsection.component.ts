import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  type ElementRef,
  inject,
  Injector,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { healthFieldShown, type HealthSubsectionDef } from '@ccwis/contracts';
import { AlertComponent, DataGridComponent, type GridColumn, IconComponent } from '@ccwis/design/angular';
import { toProblem } from '../../../core/api/api';
import { PersonHealthApi } from '../../../core/api/person-health-api';
import { agencyToday } from '../../../core/session/session.service';
import { CodeLabels } from '../../../shared/labels';
import { PROFILE_SECTION } from '../profile-context';
import { cell, type HealthRow, healthRows, inRange, shown, yearsOld } from './health-defs';
import { HealthEntryFormComponent } from './health-entry-form.component';
import { HealthOutOfHome } from './health-context';
import { HealthExamScheduleComponent, ImmunizationGroupsComponent } from './health-extras.component';
import { MedicationActionsComponent } from './medication-actions.component';

/** The Medical Assistance a child in out-of-home care has automatically (spec C-2.5 insurance). */
const AUTO_MA = 'auto-medical-assistance';

/**
 * Video 10 validation (216–218): one Health sub-section of the person profile, drawn from its
 * definition: the B9 grid with View, the record's view with Edit and Entered in error (and, for a
 * medication, Refill, Medication change and Audit log), and Add. Health is sensitive: shown and
 * changed only with `person.sensitive.read`, every view and change audited by the server.
 */
@Component({
  selector: 'ccwis-health-subsection',
  imports: [
    FormsModule,
    AlertComponent,
    DataGridComponent,
    IconComponent,
    HealthEntryFormComponent,
    HealthExamScheduleComponent,
    ImmunizationGroupsComponent,
    MedicationActionsComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let d = def();
    @let p = ctx.person();
    <section class="ds-card ds-banded section" [attr.aria-labelledby]="d.kind + '-h'">
      <header>
        <h2 [id]="d.kind + '-h'">{{ d.label }}</h2>
      </header>
      <div class="ds-card-body ds-stack">
        @if (d.intro) {
          <p class="ds-hint">{{ d.intro }}</p>
        }
        @if (d.under5 && under5()) {
          <ds-alert type="info" heading="A child under 5">
            <p>
              Feeding, mobility and speech, sleeping and elimination matter most at this age; keep them
              current.
            </p>
          </ds-alert>
        }
        @if (problem(); as e) {
          <ds-alert type="error" heading="That did not work"
            ><p>{{ e }}</p></ds-alert
          >
        }
        @if (restricted()) {
          <p class="ds-muted">You do not have access to health records.</p>
        } @else {
          @if (d.kind === 'examination') {
            <ccwis-health-exam-schedule [rows]="rows()" />
          }
          @if (d.kind === 'immunization') {
            <div class="filters" role="group" aria-label="Immunization dates">
              <div class="ds-field">
                <label for="imm-from">Immunizations from</label>
                <input id="imm-from" type="date" [(ngModel)]="from" (ngModelChange)="tick.set(tick() + 1)" />
              </div>
              <div class="ds-field">
                <label for="imm-to">Immunizations to</label>
                <input id="imm-to" type="date" [(ngModel)]="to" (ngModelChange)="tick.set(tick() + 1)" />
              </div>
            </div>
          }
          <ds-data-grid
            [caption]="d.label"
            [storageKey]="'person-health-' + d.kind"
            [columns]="columns()"
            [rows]="shownRows()"
            [searchable]="shownRows().length > 10"
            [filterable]="false"
            [emptyMessage]="'No ' + d.item + ' recorded.'"
          />
          @if (d.kind === 'immunization') {
            <ccwis-immunization-groups [rows]="shownRows()" [birthDate]="p.birthDate" />
          }
          @if (viewing(); as v) {
            <section class="ds-card view" [attr.aria-labelledby]="d.kind + '-view-h'">
              <h3 [id]="d.kind + '-view-h'" tabindex="-1" #viewHeading>{{ title(v) }}</h3>
              <dl class="ds-dl">
                @for (f of d.fields; track f.key) {
                  @if (healthFieldShown(f, v.values)) {
                    <dt>{{ f.label }}</dt>
                    <dd>{{ show(f.key, v) }}</dd>
                  }
                }
              </dl>
              @if (v.id === autoMa) {
                <p class="ds-hint">Shown while the child is in out-of-home care; nothing is stored.</p>
              } @else if (canEdit()) {
                <div class="row">
                  <button type="button" class="ds-btn" (click)="edit(v)">
                    <ds-icon name="edit" [size]="18" /> Edit this {{ d.item }}
                  </button>
                  <button type="button" class="ds-btn" (click)="removing.set(true)">
                    <ds-icon name="delete" [size]="18" /> Entered in error
                  </button>
                </div>
                @if (removing()) {
                  <form class="row" (ngSubmit)="remove(v)">
                    <div class="ds-field">
                      <label for="health-rm-reason"
                        >Why remove it <span class="ds-req">(required)</span></label
                      >
                      <input id="health-rm-reason" name="reason" [(ngModel)]="reason" />
                    </div>
                    <button type="submit" class="ds-btn danger" [disabled]="reason.trim().length < 5">
                      Remove
                    </button>
                    <button type="button" class="ds-btn" (click)="removing.set(false)">Keep it</button>
                  </form>
                }
              }
              @if (d.kind === 'medication' && v.id !== autoMa) {
                <ccwis-medication-actions
                  [row]="v"
                  [personId]="p.id"
                  [canEdit]="canEdit()"
                  (changed)="saved($event)"
                />
              }
              <div>
                <button type="button" class="ds-btn" (click)="viewingId.set(null)">
                  <ds-icon name="close" [size]="18" /> Close the {{ d.item }}
                </button>
              </div>
            </section>
          }
          @if (canEdit()) {
            @if (form(); as f) {
              <ccwis-health-entry-form
                [def]="d"
                [personId]="p.id"
                [row]="f === 'new' ? null : f"
                (saved)="saved($event)"
                (cancelled)="form.set(null)"
              />
            } @else {
              <div>
                <button type="button" class="ds-btn" (click)="add()">
                  <ds-icon name="add" [size]="18" /> Add {{ d.item }}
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
    .row,
    .filters {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem 1rem;
      align-items: end;
      margin: 0.5rem 0;
    }
  `,
})
export class HealthSubsectionComponent {
  protected readonly ctx = inject(PROFILE_SECTION);
  protected readonly codes = inject(CodeLabels);
  private readonly api = inject(PersonHealthApi);
  private readonly ooh = inject(HealthOutOfHome);
  private readonly injector = inject(Injector);
  readonly def = input.required<HealthSubsectionDef>();

  protected readonly healthFieldShown = healthFieldShown;
  protected readonly autoMa = AUTO_MA;
  protected readonly problem = signal('');
  protected readonly form = signal<HealthRow | 'new' | null>(null);
  protected readonly viewingId = signal<string | null>(null);
  protected readonly removing = signal(false);
  protected readonly tick = signal(0);
  private readonly viewHeading = viewChild<ElementRef<HTMLElement>>('viewHeading');
  protected from = '';
  protected to = '';
  protected reason = '';

  protected readonly restricted = computed(() => this.ctx.person().sections['health']?.restricted !== false);
  protected readonly canEdit = computed(() => this.ctx.canEdit() && this.ctx.person().canSeeSensitive);
  protected readonly under5 = computed(() => {
    const age = yearsOld(this.ctx.person().birthDate, agencyToday());
    return age !== null && age < 5;
  });

  protected readonly rows = computed(() => {
    const rows = healthRows(this.def(), this.ctx.person().sections['health']);
    return this.def().kind === 'insurance' ? [...this.autoInsurance(rows), ...rows] : rows;
  });
  protected readonly shownRows = computed(() => {
    this.tick();
    return this.def().kind === 'immunization'
      ? this.rows().filter((r) => inRange(r, this.from, this.to))
      : this.rows();
  });
  protected readonly viewing = computed(() => this.rows().find((r) => r.id === this.viewingId()) ?? null);

  protected readonly columns = computed((): GridColumn<HealthRow>[] => {
    const d = this.def();
    const birth = this.ctx.person().birthDate;
    const label = (t: string, k: string) => this.codes.label(t, k);
    return [
      ...d.columns.map((c): GridColumn<HealthRow> => ({
        key: c.field,
        label: c.header,
        value: (r) => cell(d, r, c.field, label, birth),
        sortValue: (r) => {
          const v = c.field === 'updatedAt' ? r.updatedAt : r.values[c.field];
          return typeof v === 'number' ? v : String(v ?? '');
        },
      })),
      {
        key: 'view',
        label: 'Action',
        value: () => '',
        sortable: false,
        filterable: false,
        action: { label: () => 'View', run: (r) => this.view(r), ariaLabel: (r) => `View ${this.title(r)}` },
      },
    ];
  });

  /** "examination Annual physical, 11/01/2026": the row's first grid value and its date. */
  protected title(r: HealthRow): string {
    const d = this.def();
    const first = cell(d, r, d.columns[0]?.field ?? '', (t, k) => this.codes.label(t, k), null);
    return `the ${d.item} ${first}${r.fromOn ? `, ${shown({ key: '', label: '', kind: 'date' }, r.fromOn, () => '')}` : ''}`;
  }

  protected show(key: string, r: HealthRow): string {
    const f = this.def().fields.find((x) => x.key === key);
    return shown(f, r.values[key], (t, k) => this.codes.label(t, k));
  }

  /** Medical Assistance while in out-of-home care, unless a current Medical Assistance record exists. */
  private autoInsurance(rows: readonly HealthRow[]): HealthRow[] {
    const removal = this.ooh.current();
    if (!removal) return [];
    if (rows.some((r) => !r.toOn && r.values['insuranceType'] === 'medical-assistance')) return [];
    const startOn = removal.removedAt.slice(0, 10);
    return [
      {
        id: AUTO_MA,
        version: 0,
        item: { id: AUTO_MA, version: 0 },
        values: {
          insuranceType: 'medical-assistance',
          plan: `Automatic while in out-of-home care (case ${removal.caseNumber})`,
          startOn,
        },
        fromOn: startOn,
        toOn: null,
        updatedAt: null,
        description: 'Medical Assistance',
      },
    ];
  }

  protected add(): void {
    this.viewingId.set(null);
    this.form.set('new');
  }

  protected edit(r: HealthRow): void {
    this.viewingId.set(null);
    this.form.set(r);
  }

  private view(r: HealthRow): void {
    this.form.set(null);
    this.removing.set(false);
    this.viewingId.set(r.id);
    afterNextRender(() => this.viewHeading()?.nativeElement.focus(), { injector: this.injector });
  }

  protected async remove(r: HealthRow): Promise<void> {
    this.problem.set('');
    try {
      await this.api.remove(this.ctx.person().id, r.id, this.reason.trim());
      this.reason = '';
      this.removing.set(false);
      this.viewingId.set(null);
      await this.ctx.changed(
        `${this.def().item.charAt(0).toUpperCase()}${this.def().item.slice(1)} removed.`,
      );
    } catch (err) {
      this.problem.set(toProblem(err).message);
    }
  }

  protected async saved(message: string): Promise<void> {
    this.form.set(null);
    this.viewingId.set(null);
    await this.ctx.changed(message);
    // An exam or a medication may have ticked an out-of-home checklist item (increment 233).
    const kind = this.def().kind;
    if (kind === 'examination' || kind === 'medication') await this.ooh.reload(this.ctx.person().id);
  }
}
