import { ChangeDetectionStrategy, Component, computed, inject, type OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  AlertComponent,
  DashboardGridComponent,
  DonutCardComponent,
  KpiRowComponent,
  PageHeaderComponent,
} from '@ccwis/design/angular';
import { byEmail, preferenceGlance } from './notification-figures';
import { UsefulLinksComponent } from '../../shared/useful-links.component';
import { type ApiProblem, toProblem } from '../../core/api/api';
import {
  type EmailChoice,
  type NotificationPreferences,
  NotificationsApi,
} from '../../core/api/notifications-api';

interface Choice {
  type: string;
  label: string;
  mandatory: boolean;
  inApp: boolean;
  email: EmailChoice;
}

/**
 * Increment 162 (page `work-notification-preferences`; phase 2 §4.6 "opt-in channels and quiet
 * hours within what the agency allows"): per notification type, in-app on or off (a required type
 * stays on), e-mail off, immediately or in the daily digest, and quiet hours when e-mail waits.
 */
@Component({
  selector: 'ccwis-notification-preferences',
  imports: [
    PageHeaderComponent,
    AlertComponent,
    FormsModule,
    KpiRowComponent,
    DashboardGridComponent,
    DonutCardComponent,
    UsefulLinksComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- Increment 256 (look kit): header drawing; Save stays the form's primary action. -->
    <ds-page-header
      art="documents"
      title="Notification preferences"
      subtitle="Choose how you are told. Some notifications are required by your agency and stay on."
      [crumbs]="[
        { label: 'Workspace', link: '/app/home' },
        { label: 'Notifications', link: '/app/notifications' },
        { label: 'Preferences' },
      ]"
    />
    <div aria-live="polite">
      @if (saved()) {
        <ds-alert type="success">Your preferences are saved.</ds-alert>
      }
    </div>
    @if (problem(); as p) {
      <ds-alert type="error" heading="That did not work" [reference]="p.reference">{{ p.message }}</ds-alert>
    }
    @if (prefs(); as p) {
      <!-- Increment 197: what the saved preferences add up to. -->
      <!-- Increment 256: as the kit's tinted tiles, the form in a banded card, the e-mail donut in the rail. -->
      <ds-dashboard-grid railLabel="Preferences at a glance">
        <ds-kpi-row kpis fit label="Saved preferences at a glance" [tiles]="glance()" />
        <form class="ds-card ds-banded" aria-labelledby="prefs-h" (ngSubmit)="save()">
          <header><h2 id="prefs-h">How you are told</h2></header>
          <div class="ds-card-body">
            <div class="wrap" tabindex="0" role="region" aria-labelledby="prefs-caption">
              <table class="prefs">
                <caption id="prefs-caption">
                  Notification types
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Notification type</th>
                    <th scope="col">In-app</th>
                    <th scope="col">E-mail</th>
                  </tr>
                </thead>
                <tbody>
                  @for (c of choices(); track c.type) {
                    <tr>
                      <th scope="row">
                        {{ c.label }}
                        @if (c.mandatory) {
                          <span class="ds-muted small">(required)</span>
                        }
                      </th>
                      <td>
                        <input
                          type="checkbox"
                          [attr.aria-label]="'In-app: ' + c.label"
                          [name]="'inapp-' + c.type"
                          [(ngModel)]="c.inApp"
                          [disabled]="c.mandatory"
                        />
                      </td>
                      <td>
                        <select
                          [attr.aria-label]="'E-mail: ' + c.label"
                          [name]="'email-' + c.type"
                          [(ngModel)]="c.email"
                          [disabled]="!p.allowed.email"
                        >
                          <option value="off">Off</option>
                          <option value="immediate">Immediately</option>
                          @if (p.allowed.digest) {
                            <option value="daily">Daily digest</option>
                          }
                        </select>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            @if (p.allowed.quietHours) {
              <fieldset class="quiet">
                <legend>Quiet hours (e-mail waits until they end; in-app is not held)</legend>
                <div class="ds-field">
                  <label for="quiet-start">From</label>
                  <input id="quiet-start" name="quietStart" type="time" [(ngModel)]="quietStart" />
                </div>
                <div class="ds-field">
                  <label for="quiet-end">Until</label>
                  <input id="quiet-end" name="quietEnd" type="time" [(ngModel)]="quietEnd" />
                </div>
              </fieldset>
            }
            <button type="submit" class="ds-btn primary" [disabled]="saving()">Save preferences</button>
          </div>
        </form>
        <div rail class="ds-rail-stack">
          @if (emailSlices().length) {
            <ds-donut-card
              heading="E-mail"
              label="Notification types by e-mail choice"
              unit="Notification types"
              [slices]="emailSlices()"
            />
          }
          <ccwis-useful-links />
        </div>
      </ds-dashboard-grid>
    }
  `,
  styles: `
    /* Phase 2: a bordered table with real-size controls (24px+ targets), the quiet hours as a sub-panel
       and Save on its own footer line. */
    .wrap {
      overflow-x: auto;
      margin-bottom: var(--space-5);
      border: 1px solid var(--line);
      border-radius: var(--radius-md);
    }
    .prefs {
      width: 100%;
      border-collapse: collapse;
    }
    .prefs caption {
      text-align: left;
      font-weight: 700;
      padding: var(--space-3) var(--space-3) var(--space-2);
    }
    .prefs th,
    .prefs td {
      text-align: left;
      vertical-align: middle;
      padding: var(--space-2) var(--space-3);
      border-bottom: 1px solid var(--line-soft);
    }
    .prefs thead th {
      font-size: var(--text-sm);
      color: var(--muted);
      background: var(--surface-sunken, var(--hover));
      border-bottom: 1px solid var(--line);
    }
    .prefs tbody th {
      font-weight: 600;
    }
    .prefs tbody tr:last-child th,
    .prefs tbody tr:last-child td {
      border-bottom: 0;
    }
    .prefs tbody tr:hover th,
    .prefs tbody tr:hover td {
      background: var(--hover);
    }
    .prefs thead th:nth-child(2),
    .prefs td:nth-child(2) {
      width: 6rem;
      text-align: center;
    }
    .prefs thead th:nth-child(3),
    .prefs td:nth-child(3) {
      width: 12rem;
    }
    .prefs input[type='checkbox'] {
      width: 1.25rem;
      height: 1.25rem;
      margin: 0;
      vertical-align: middle;
    }
    .prefs select {
      width: 100%;
      min-width: 9rem;
      min-height: 2.25rem;
      padding: 0 var(--space-2);
      font: inherit;
      font-size: var(--text-sm);
      color: var(--text);
      background-color: var(--surface);
      border: 1px solid var(--control-border, var(--border));
      border-radius: var(--control-radius, 4px);
    }
    .prefs select:disabled {
      color: var(--muted);
      cursor: not-allowed;
    }
    .small {
      font-size: var(--text-sm);
      font-weight: 400;
    }
    .quiet {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-4);
      border: 1px solid var(--line);
      border-radius: var(--radius-md);
      margin: 0 0 var(--space-5);
      padding: var(--space-3) var(--space-4) var(--space-4);
    }
    .quiet legend {
      padding: 0 var(--space-2);
      font-weight: 600;
    }
    .quiet .ds-field {
      margin: 0;
    }
    .ds-card-body > button[type='submit'] {
      display: flex;
      margin-left: auto;
    }
  `,
})
export class NotificationPreferencesComponent implements OnInit {
  private readonly api = inject(NotificationsApi);
  protected readonly prefs = signal<NotificationPreferences | null>(null);
  protected readonly glance = computed(() => preferenceGlance(this.prefs()));
  /** Increment 256: the saved e-mail choices (notification-figures.ts, unit tested). */
  protected readonly emailSlices = computed(() => byEmail(this.prefs()));
  protected readonly choices = signal<Choice[]>([]);
  protected readonly saving = signal(false);
  protected readonly saved = signal(false);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected quietStart = '';
  protected quietEnd = '';

  async ngOnInit(): Promise<void> {
    try {
      this.show(await this.api.preferences());
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected async save(): Promise<void> {
    const p = this.prefs();
    if (!p) return;
    this.saving.set(true);
    this.saved.set(false);
    this.problem.set(null);
    try {
      const types: Record<string, { inApp: boolean; email: EmailChoice }> = {};
      for (const c of this.choices()) types[c.type] = { inApp: c.mandatory || c.inApp, email: c.email };
      this.show(
        await this.api.savePreferences(
          { types, quietStart: this.quietStart || null, quietEnd: this.quietEnd || null },
          p.version,
        ),
      );
      this.saved.set(true);
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.saving.set(false);
    }
  }

  private show(p: NotificationPreferences): void {
    this.prefs.set(p);
    this.choices.set(p.types.map((t) => ({ ...t })));
    this.quietStart = p.quietStart ?? '';
    this.quietEnd = p.quietEnd ?? '';
  }
}
