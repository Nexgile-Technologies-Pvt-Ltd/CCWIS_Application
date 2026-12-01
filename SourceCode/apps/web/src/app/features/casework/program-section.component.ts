import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  type OnInit,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlertComponent, ChecklistComponent } from '@ccwis/design/angular';
import { CcwisApi, type CaseProgramView, type ServiceCaseView } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels } from '../../shared/labels';

/**
 * The case's program and changing it (FD 04 "Program Assignment"; increment 19). Shown only for
 * programs that have sub-programs to change between (kinship navigation formal and informal).
 */
@Component({
  selector: 'ccwis-program-section',
  imports: [FormsModule, AlertComponent, ChecklistComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (view(); as v) {
      @if (v.codeTable) {
        <section class="ds-card" aria-labelledby="pg-h">
          <header><h2 id="pg-h">Program</h2></header>
          <div class="ds-card-body">
            <p>
              {{ codes.label('program-area', v.programArea) }} ·
              <strong>{{ codes.label(v.codeTable, v.subProgramArea ?? '') }}</strong>
            </p>
            @if (problem(); as p) {
              <ds-alert type="error" heading="That did not work" [reference]="p.reference">
                <p>{{ p.message }}</p>
              </ds-alert>
            }
            @if (canWork()) {
              <form class="change" (ngSubmit)="change()">
                @if (v.checklistMessage) {
                  <p class="ds-hint">{{ v.checklistMessage }}</p>
                }
                <ds-checklist [items]="v.checks" />
                <div class="ds-field">
                  <label for="pg-to">Change to</label>
                  <select id="pg-to" name="to" [(ngModel)]="to">
                    <option value="">Choose…</option>
                    @for (o of codes.options(v.codeTable); track o.key) {
                      @if (o.key !== v.subProgramArea) {
                        <option [value]="o.key">{{ o.label }}</option>
                      }
                    }
                  </select>
                </div>
                <div class="ds-field">
                  <label for="pg-why">Reason <span class="ds-req">(required)</span></label>
                  <textarea id="pg-why" name="why" rows="2" [(ngModel)]="reason"></textarea>
                </div>
                <button
                  type="submit"
                  class="ds-btn"
                  [disabled]="busy() || !to || reason.trim().length < 3 || !ready()"
                >
                  Change the program
                </button>
              </form>
            }
          </div>
        </section>
      }
    }
  `,
  styles: `
    .change {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
      align-items: flex-start;
    }
  `,
})
export class ProgramSectionComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly case = input.required<ServiceCaseView>();
  readonly changed = output<string>();

  protected readonly view = signal<CaseProgramView | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected to = '';
  protected reason = '';

  protected readonly canWork = computed(() => this.case().isFamilyWorker && this.case().status === 'open');
  protected readonly ready = computed(() => (this.view()?.checks ?? []).every((c) => c.met));

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  private async load(): Promise<void> {
    try {
      const v = await this.api.caseProgram(this.case().id);
      if (v.codeTable) await this.codes.load('program-area', v.codeTable);
      this.view.set(v);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected async change(): Promise<void> {
    this.problem.set(null);
    this.busy.set(true);
    try {
      await this.api.casework(`cases/${this.case().id}/program`, {
        subProgramArea: this.to,
        reason: this.reason,
      });
      this.to = '';
      this.reason = '';
      await this.load();
      this.changed.emit('Program changed.');
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
