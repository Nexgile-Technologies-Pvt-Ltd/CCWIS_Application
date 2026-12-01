import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CcwisApi, type ReportView } from '../../core/api/ccwis-api';
import { toProblem } from '../../core/api/api';
import { CodeLabels } from '../../shared/labels';
import { appendDictated, DictationButtonComponent } from '../../shared/dictation-button.component';

/**
 * CJAMS "Navigate to Narrative" (increment 100; FD 01 CPS IR, Intake override): within the override
 * window the supervisor corrects the narrative and, for a screened-out report, screens it in
 * directly with a worker and pathway, without returning it to the intake worker.
 */
@Component({
  selector: 'ccwis-override-narrative',
  imports: [FormsModule, DictationButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ds-stack">
      @if (problem(); as e) {
        <p class="ds-error" role="alert">{{ e }}</p>
      }
      <h3 class="h3">Navigate to narrative</h3>
      <div class="ds-field">
        <label for="on-text">Narrative</label>
        <textarea id="on-text" name="onText" rows="5" [(ngModel)]="narrative"></textarea>
        <!-- CPS-009: speech to text. -->
        <ccwis-dictation-button field="Narrative" (heard)="narrative = dictate(narrative, $event)" />
      </div>
      <div class="ds-field">
        <label for="on-why">Why it changed <span class="ds-req">(required)</span></label>
        <input id="on-why" name="onWhy" [(ngModel)]="narrativeReason" />
      </div>
      <button
        type="button"
        class="ds-btn"
        [disabled]="busy() || narrative.trim().length < 10 || narrativeReason.trim().length < 5"
        (click)="saveNarrative()"
      >
        Save the corrected narrative
      </button>
      @if (report().status === 'screened-out' && report().availableActions.includes('override-screen-in')) {
        <h3 class="h3">Screen in now</h3>
        <div class="row">
          <div class="ds-field">
            <label for="on-worker">Caseworker</label>
            <select id="on-worker" name="onWorker" [(ngModel)]="workerId">
              <option value="">Me (the supervisor)</option>
              @for (w of workers(); track w.id) {
                <option [value]="w.id">{{ w.displayName }}</option>
              }
            </select>
          </div>
          <div class="ds-field">
            <label for="on-path">Pathway</label>
            <select id="on-path" name="onPath" [(ngModel)]="pathway">
              @for (o of codes.options('case-pathway'); track o.key) {
                <option [value]="o.key">{{ o.label }}</option>
              }
            </select>
          </div>
        </div>
        <div class="ds-field">
          <label for="on-reason">Reason for screening in <span class="ds-req">(required)</span></label>
          <textarea id="on-reason" name="onReason" rows="2" [(ngModel)]="screenInReason"></textarea>
          <ccwis-dictation-button
            field="Reason for screening in"
            (heard)="screenInReason = dictate(screenInReason, $event)"
          />
        </div>
        <button
          type="button"
          class="ds-btn primary"
          [disabled]="busy() || screenInReason.trim().length < 5"
          (click)="screenIn()"
        >
          Screen in and open the case
        </button>
      }
    </div>
  `,
  styles: `
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem 1rem;
      align-items: flex-end;
    }
  `,
})
export class OverrideNarrativeComponent {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly report = input.required<ReportView>();
  readonly workers = input<{ id: string; displayName: string }[]>([]);
  readonly changed = output<string>();

  protected readonly busy = signal(false);
  protected readonly problem = signal('');
  protected narrative = '';
  protected narrativeReason = '';
  protected workerId = '';
  protected pathway = 'ir';
  protected screenInReason = '';
  protected readonly dictate = appendDictated;

  constructor() {
    void this.codes.load('case-pathway');
    effect(() => {
      this.narrative = this.report().narrative ?? '';
    });
  }

  protected saveNarrative(): Promise<void> {
    return this.run(
      () =>
        this.api.overrideReportPost(this.report(), 'narrative', {
          narrative: this.narrative.trim(),
          reason: this.narrativeReason.trim(),
        }),
      'Narrative corrected.',
    );
  }

  protected screenIn(): Promise<void> {
    return this.run(
      () =>
        this.api.overrideReportPost(this.report(), 'screen-in', {
          ...(this.workerId ? { workerId: this.workerId } : {}),
          pathway: this.pathway,
          reason: this.screenInReason.trim(),
        }),
      'Screened in: the case is open.',
    );
  }

  private async run(work: () => Promise<unknown>, message: string): Promise<void> {
    this.busy.set(true);
    this.problem.set('');
    try {
      await work();
      this.narrativeReason = '';
      this.screenInReason = '';
      this.changed.emit(message);
    } catch (err) {
      const p = toProblem(err);
      this.problem.set([p.message, ...p.details.map((x) => x.message)].join(' '));
    } finally {
      this.busy.set(false);
    }
  }
}
