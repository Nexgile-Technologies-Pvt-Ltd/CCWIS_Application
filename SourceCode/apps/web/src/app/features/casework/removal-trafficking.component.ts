import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  type OnInit,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlertComponent, shortDate } from '@ccwis/design/angular';
import { CcwisApi, type RemovalView } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';

type Answer = '' | 'yes' | 'no';

/**
 * Sex trafficking facts of a removal (45 CFR 1355.44(d)(5)–(d)(6); increment 34): before care and
 * during this episode, with the dates the agency reported it to law enforcement. Not answered stays
 * blank, so federal reporting shows it as missing rather than "no".
 */
@Component({
  selector: 'ccwis-removal-trafficking',
  imports: [FormsModule, AlertComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h4 class="h4">Sex trafficking</h4>
    @if (problem(); as p) {
      <ds-alert type="error" heading="That did not work" [reference]="p.reference">
        @for (d of p.details; track $index) {
          <p>{{ d.message }}</p>
        } @empty {
          <p>{{ p.message }}</p>
        }
      </ds-alert>
    }
    @if (canWork()) {
      <form class="sub" (ngSubmit)="save()">
        <fieldset class="ds-form-panel">
          <legend>Victim of sex trafficking</legend>
          <div class="ds-field">
            <label [for]="'tr-b-' + removal().id">Before entering care</label>
            <select [id]="'tr-b-' + removal().id" name="before" [(ngModel)]="before">
              <option value="">Not answered</option>
              <option value="yes">Yes</option>
              <option value="no">No</option>
            </select>
          </div>
          @if (before === 'yes') {
            <div class="ds-field">
              <label [for]="'tr-bd-' + removal().id">Date reported to law enforcement</label>
              <input [id]="'tr-bd-' + removal().id" type="date" name="beforeOn" [(ngModel)]="beforeOn" />
            </div>
          }
          <div class="ds-field">
            <label [for]="'tr-c-' + removal().id">While in care (this episode)</label>
            <select [id]="'tr-c-' + removal().id" name="inCare" [(ngModel)]="inCare">
              <option value="">Not answered</option>
              <option value="yes">Yes</option>
              <option value="no">No</option>
            </select>
          </div>
          @if (inCare === 'yes') {
            <div class="ds-field">
              <label [for]="'tr-cd-' + removal().id"
                >Dates reported to law enforcement (one per line, YYYY-MM-DD)</label
              >
              <textarea
                [id]="'tr-cd-' + removal().id"
                name="inCareOn"
                rows="2"
                [(ngModel)]="inCareOn"
              ></textarea>
            </div>
          }
          <button type="submit" class="ds-btn" [disabled]="busy()">Save</button>
        </fieldset>
      </form>
    } @else {
      <p>
        Before care: {{ label(removal().trafficking?.before) }}
        @if (removal().trafficking?.beforeReportedOn; as on) {
          (reported {{ date(on) }})
        }
        · while in care: {{ label(removal().trafficking?.inCare) }}
      </p>
    }
  `,
  styleUrl: './removals-section.component.css',
})
export class RemovalTraffickingComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  readonly removal = input.required<RemovalView>();
  readonly canWork = input(false);
  readonly changed = output<string>();

  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly date = shortDate;
  protected before: Answer = '';
  protected beforeOn = '';
  protected inCare: Answer = '';
  protected inCareOn = '';

  ngOnInit(): void {
    const t = this.removal().trafficking;
    this.before = (t?.before ?? '') as Answer;
    this.beforeOn = t?.beforeReportedOn ?? '';
    this.inCare = (t?.inCare ?? '') as Answer;
    this.inCareOn = (t?.inCareReportDates ?? []).join('\n');
  }

  protected label(answer: string | null | undefined): string {
    return answer === 'yes' ? 'yes' : answer === 'no' ? 'no' : 'not answered';
  }

  protected async save(): Promise<void> {
    this.problem.set(null);
    this.busy.set(true);
    try {
      // Increment 132 (F4 phase 1): the removal's version as If-Match.
      await this.api.caseworkPut(
        `removals/${this.removal().id}/trafficking`,
        {
          before: this.before || null,
          beforeReportedOn: this.before === 'yes' && this.beforeOn ? this.beforeOn : null,
          inCare: this.inCare || null,
          inCareReportDates:
            this.inCare === 'yes'
              ? this.inCareOn
                  .split(/\s+/)
                  .map((d) => d.trim())
                  .filter(Boolean)
              : [],
        },
        this.removal().version,
      );
      this.changed.emit('Sex trafficking facts saved.');
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
