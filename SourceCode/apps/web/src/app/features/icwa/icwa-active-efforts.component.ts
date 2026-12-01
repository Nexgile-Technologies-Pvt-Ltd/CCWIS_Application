import { ChangeDetectionStrategy, Component, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlertComponent, IconComponent, StatusChipComponent } from '@ccwis/design/angular';
import type { ActiveEffort, EffortPeriod, MifpaView } from './icwa-court-types';
import { IcwaWork } from './icwa-work';

/**
 * Active efforts log (increment 179; M2 `mn-icwa-active-efforts`; Minn. Stat. 260.762; 25 CFR
 * 23.2, 23.120): efforts by the ten elements of 260.762 subd. 2a(b), for the child and, at once, the
 * siblings; reporting periods with the elements still without an effort, the adequacy determination
 * by the supervisor or the court (distinct from reasonable efforts) and completion.
 */
@Component({
  selector: 'ccwis-icwa-active-efforts',
  imports: [IconComponent, FormsModule, AlertComponent, StatusChipComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="transfer" [attr.aria-labelledby]="'ae-h-' + childId()">
      <h4 class="h4" [id]="'ae-h-' + childId()">Active efforts</h4>
      @if (problem(); as p) {
        <ds-alert type="error" heading="That did not work" [reference]="p.reference">
          @for (d of p.details; track $index) {
            <p>{{ d.message }}</p>
          } @empty {
            <p>{{ p.message }}</p>
          }
        </ds-alert>
      }
      @for (p of periods(); track p.id) {
        <article class="episode" [attr.aria-labelledby]="'aep-' + p.id">
          <p [id]="'aep-' + p.id">
            <strong>Reporting period {{ date(p.periodFrom) }} to {{ date(p.periodTo) }}</strong>
            <ds-status-chip
              [label]="p.status === 'complete' ? 'Complete' : 'Open'"
              [tone]="p.status === 'complete' ? 'success' : 'info'"
            />
          </p>
          <p class="ds-muted">
            {{ p.efforts.length }} efforts ·
            {{
              p.adequacy
                ? codes.label('active-efforts-adequacy', p.adequacy) +
                  ' (' +
                  codes.label('active-efforts-determined-by', p.determinedBy!) +
                  ', ' +
                  date(p.determinedOn!) +
                  ')'
                : 'No determination yet'
            }}
          </p>
          @if (p.missingElements.length) {
            <p class="ds-muted">No effort yet for: {{ missing(p) }}</p>
          }
          @if (canWork() && p.status === 'open') {
            @let f = determinationFor(p);
            <form class="inline" (ngSubmit)="determine(p)">
              <fieldset class="ds-form-panel">
                <legend>Active efforts determination</legend>
                <div class="ds-field">
                  <label [for]="'aed-a-' + p.id">Determination</label>
                  <select [id]="'aed-a-' + p.id" name="adequacy" [(ngModel)]="f.adequacy">
                    <option value="">Choose…</option>
                    @for (o of codes.options('active-efforts-adequacy'); track o.key) {
                      <option [value]="o.key">{{ o.label }}</option>
                    }
                  </select>
                </div>
                <div class="ds-field">
                  <label [for]="'aed-b-' + p.id">Determined by</label>
                  <select [id]="'aed-b-' + p.id" name="by" [(ngModel)]="f.determinedBy">
                    <option value="">Choose…</option>
                    @for (o of codes.options('active-efforts-determined-by'); track o.key) {
                      <option [value]="o.key">{{ o.label }}</option>
                    }
                  </select>
                </div>
                <div class="ds-field">
                  <label [for]="'aed-d-' + p.id">Determined on</label>
                  <input
                    [id]="'aed-d-' + p.id"
                    type="date"
                    name="on"
                    [max]="today"
                    [(ngModel)]="f.determinedOn"
                  />
                </div>
                <label class="ds-check"
                  ><input type="checkbox" name="distinct" [(ngModel)]="f.distinct" /> About active efforts,
                  more than reasonable efforts</label
                >
                <button
                  type="submit"
                  class="ds-btn"
                  [disabled]="busy() || !f.adequacy || !f.determinedBy || !f.determinedOn || !f.distinct"
                >
                  Record the determination
                </button>
              </fieldset>
            </form>
            <button
              type="button"
              class="ds-btn secondary"
              [disabled]="busy() || p.periodTo > today || !p.adequacy"
              [attr.aria-describedby]="p.adequacy ? null : 'aec-hint-' + p.id"
              (click)="complete(p)"
            >
              Mark the period complete
            </button>
            @if (!p.adequacy) {
              <p class="ds-muted" [id]="'aec-hint-' + p.id">
                Record the determination first: a completed period cannot be changed.
              </p>
            }
          }
        </article>
      } @empty {
        <p class="ds-muted">No reporting period.</p>
      }
      <ul class="list" aria-label="Active efforts recorded">
        @for (e of efforts(); track e.id) {
          <li>
            {{ date(e.effortOn) }} · {{ codes.label('active-effort-element', e.element) }}:
            {{ e.description }} {{ e.partners ? '· with ' + e.partners : ''
            }}{{ e.siblingGroupId ? ' · with siblings' : '' }}
          </li>
        } @empty {
          <li class="ds-muted">No active efforts recorded.</li>
        }
      </ul>
      @if (canWork()) {
        <form class="sub" (ngSubmit)="record()">
          <fieldset class="ds-form-panel ds-form-group">
            <legend><ds-icon name="account_balance" [size]="20" />Record an active effort</legend>
            <div class="ds-field">
              <label [for]="'ae-e-' + childId()">Element (Minn. Stat. 260.762 subd. 2a(b))</label>
              <select [id]="'ae-e-' + childId()" name="element" [(ngModel)]="draft.element">
                <option value="">Choose…</option>
                @for (o of codes.options('active-effort-element'); track o.key) {
                  <option [value]="o.key">{{ o.label }}</option>
                }
              </select>
            </div>
            <div class="ds-field">
              <label [for]="'ae-o-' + childId()">Date of the effort</label>
              <input
                [id]="'ae-o-' + childId()"
                type="date"
                name="on"
                [max]="today"
                [(ngModel)]="draft.effortOn"
              />
            </div>
            <div class="ds-field">
              <label [for]="'ae-d-' + childId()">What was done</label>
              <textarea
                [id]="'ae-d-' + childId()"
                name="desc"
                rows="2"
                maxlength="4000"
                [(ngModel)]="draft.description"
              ></textarea>
            </div>
            <div class="ds-field">
              <label [for]="'ae-p-' + childId()">Provider, tribe or family member involved</label>
              <input
                [id]="'ae-p-' + childId()"
                name="partners"
                maxlength="300"
                [(ngModel)]="draft.partners"
              />
            </div>
            @for (s of siblings(); track s.id) {
              <label class="ds-check"
                ><input type="checkbox" [name]="'sib-' + s.id" [(ngModel)]="draft.siblings[s.id]" /> Also for
                {{ s.name }}</label
              >
            }
            <button
              type="submit"
              class="ds-btn"
              [disabled]="busy() || !draft.element || !draft.effortOn || draft.description.trim().length < 5"
            >
              Record the effort
            </button>
          </fieldset>
        </form>
        <form class="inline" (ngSubmit)="openPeriod()">
          <fieldset class="ds-form-panel">
            <legend>Open a reporting period</legend>
            <div class="ds-field">
              <label [for]="'aep-f-' + childId()">From</label>
              <input [id]="'aep-f-' + childId()" type="date" name="from" [(ngModel)]="period.from" />
            </div>
            <div class="ds-field">
              <label [for]="'aep-t-' + childId()">To</label>
              <input [id]="'aep-t-' + childId()" type="date" name="to" [(ngModel)]="period.to" />
            </div>
            <button type="submit" class="ds-btn" [disabled]="busy() || !period.from || !period.to">
              Open the period
            </button>
          </fieldset>
        </form>
      }
    </section>
  `,
  styleUrl: './icwa.css',
})
export class IcwaActiveEffortsComponent extends IcwaWork {
  /** The other children of the case, for "Apply to siblings". */
  readonly siblings = input<{ id: string; name: string }[]>([]);
  protected readonly periods = signal<EffortPeriod[]>([]);
  protected readonly efforts = signal<ActiveEffort[]>([]);
  protected draft = this.blank();
  protected period = { from: '', to: '' };
  protected forms: Record<
    string,
    { adequacy: string; determinedBy: string; determinedOn: string; distinct: boolean }
  > = {};

  protected async load(): Promise<void> {
    const v = await this.api.icwaGet<MifpaView>(`children/${this.childId()}/mifpa`);
    this.periods.set(v.activeEfforts.periods.filter((p) => p.caseId === this.caseId()));
    this.efforts.set(v.activeEfforts.efforts.filter((e) => e.caseId === this.caseId()));
  }

  protected missing(p: EffortPeriod): string {
    return p.missingElements.map((k) => this.codes.label('active-effort-element', k)).join('; ');
  }

  protected determinationFor(p: EffortPeriod) {
    return (this.forms[p.id] ??= { adequacy: '', determinedBy: '', determinedOn: '', distinct: false });
  }

  protected record = () =>
    this.run(async () => {
      const siblingIds = Object.entries(this.draft.siblings)
        .filter(([, on]) => on)
        .map(([id]) => id);
      await this.api.icwaPost(`children/${this.childId()}/active-efforts`, {
        caseId: this.caseId(),
        effortOn: this.draft.effortOn,
        element: this.draft.element,
        description: this.draft.description,
        ...(this.draft.partners.trim() ? { partners: this.draft.partners } : {}),
        ...(siblingIds.length ? { siblingIds } : {}),
      });
      this.draft = this.blank();
      return 'Active effort recorded.';
    });

  protected openPeriod = () =>
    this.run(async () => {
      await this.api.icwaPost(`children/${this.childId()}/active-effort-periods`, {
        caseId: this.caseId(),
        periodFrom: this.period.from,
        periodTo: this.period.to,
      });
      this.period = { from: '', to: '' };
      return 'Reporting period opened.';
    });

  protected determine = (p: EffortPeriod) =>
    this.run(async () => {
      const f = this.determinationFor(p);
      await this.api.icwaPut(
        `active-effort-periods/${p.id}/determination`,
        {
          adequacy: f.adequacy,
          determinedBy: f.determinedBy,
          determinedOn: f.determinedOn,
          distinctFromReasonable: f.distinct,
        },
        p.version,
      );
      delete this.forms[p.id];
      return 'Determination recorded.';
    });

  protected complete = (p: EffortPeriod) =>
    this.run(async () => {
      await this.api.icwaPost(`active-effort-periods/${p.id}/complete`, {});
      return 'Reporting period complete.';
    });

  private blank() {
    return {
      element: '',
      effortOn: this.today,
      description: '',
      partners: '',
      siblings: {} as Record<string, boolean>,
    };
  }
}
