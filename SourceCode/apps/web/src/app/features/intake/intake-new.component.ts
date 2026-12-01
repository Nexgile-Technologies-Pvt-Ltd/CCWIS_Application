import { ChangeDetectionStrategy, Component, inject, type OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AlertComponent, PageHeaderComponent } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels } from '../../shared/labels';

/** First questions of the guided intake (prototype "New report"): what is the contact about, and how did it reach you? */
@Component({
  selector: 'ccwis-intake-new',
  imports: [PageHeaderComponent, AlertComponent, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ds-page-header
      title="New report"
      subtitle="The report is saved as a draft as soon as you start."
      [crumbs]="[{ label: 'Intake', link: '/app/intake' }, { label: 'New report' }]"
    />
    @if (problem(); as p) {
      <ds-alert type="error" heading="The report could not be started" [reference]="p.reference">{{
        p.message
      }}</ds-alert>
    }
    <form class="ds-card" (ngSubmit)="start()">
      <div class="ds-card-body">
        <fieldset>
          <legend>What is the contact about?</legend>
          <div class="cards purposes">
            @for (c of codes.options('intake-purpose'); track c.key) {
              <label class="card" [class.selected]="purpose === c.key">
                <input type="radio" name="purpose" [value]="c.key" [(ngModel)]="purpose" required />
                {{ c.label }}
              </label>
            }
          </div>
        </fieldset>
        <fieldset>
          <legend>How did the report reach you?</legend>
          <div class="cards">
            @for (c of codes.options('report-channel'); track c.key) {
              <label class="card" [class.selected]="channel === c.key">
                <input type="radio" name="channel" [value]="c.key" [(ngModel)]="channel" required />
                {{ c.label }}
              </label>
            }
          </div>
        </fieldset>
        <div class="foot ds-form-actions">
          <button type="submit" class="ds-btn primary" [disabled]="busy()">Start the report</button>
        </div>
      </div>
    </form>
  `,
  styles: `
    /* Phase 2: a focused start form: readable width, two clear question groups, the action in the
       shared footer row (.ds-form-actions, refresh.css). */
    form.ds-card {
      max-width: 60rem;
    }
    fieldset {
      border: 0;
      padding: 0;
      margin: 0;
      min-width: 0;
    }
    fieldset + fieldset {
      margin-top: var(--space-5);
      padding-top: var(--space-5);
      border-top: 1px solid var(--line-soft);
    }
    legend {
      font-size: var(--text-lg);
      font-weight: 700;
      margin-bottom: var(--space-3);
      padding: 0;
    }
    fieldset + fieldset > legend {
      float: left;
      width: 100%;
    }
    fieldset + fieldset > legend + * {
      clear: both;
    }
    .cards {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 11rem), 1fr));
      gap: var(--space-2);
    }
    .card {
      display: flex;
      gap: var(--space-2);
      align-items: center;
      min-height: 3rem;
      border: 1px solid var(--line);
      border-radius: var(--radius-md);
      padding: var(--space-3) var(--space-4);
      cursor: pointer;
    }
    .purposes {
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 15rem), 1fr));
    }
    .card.selected {
      border: 2px solid var(--primary);
      background: color-mix(in srgb, var(--primary) 6%, var(--surface));
    }
  `,
})
export class IntakeNewComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly router = inject(Router);
  protected readonly codes = inject(CodeLabels);
  protected readonly busy = signal(false);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected channel = 'phone';
  protected purpose = 'cps';

  async ngOnInit(): Promise<void> {
    await this.codes
      .load('report-channel', 'intake-purpose')
      .catch((err) => this.problem.set(toProblem(err)));
  }

  protected async start(): Promise<void> {
    this.busy.set(true);
    try {
      const r = await this.api.createReport(this.channel, this.purpose);
      await this.router.navigate(['/app/intake/reports', r.id], { queryParams: { step: 'received' } });
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
