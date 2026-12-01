import { ChangeDetectionStrategy, Component, inject, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IconComponent, shortDate } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { toProblem } from '../../core/api/api';

interface CpsIdHit {
  readonly cpsId: string;
  readonly receivedAt: string;
  readonly caseOpened: boolean;
}

/**
 * Increment 173 (CJAMS ROA CPS suite ROAIS-003 r18: "Search and find the CPS ID from the magnifying
 * glass option ... Or ... directly paste the CPS ID"): finds this agency's CPS intakes by number;
 * "Use" puts the number in the form's CPS ID, which the worker can also type or paste.
 */
@Component({
  selector: 'ccwis-cps-id-search',
  imports: [FormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <details class="cps-search" [open]="open()" (toggle)="open.set($any($event.target).open)">
      <summary><ds-icon name="search" [size]="18" /> Find a CPS ID</summary>
      <form class="row" (ngSubmit)="find()">
        <div class="ds-field">
          <label for="cps-q">Intake number starts with</label>
          <input id="cps-q" name="cpsQ" [(ngModel)]="q" autocomplete="off" />
        </div>
        <button type="submit" class="ds-btn small" [disabled]="q.trim().length < 2 || busy()">Search</button>
      </form>
      @if (problem(); as e) {
        <p class="ds-error" role="alert">{{ e }}</p>
      }
      @if (hits(); as list) {
        @if (list.length) {
          <ul class="hits" aria-label="CPS IDs found">
            @for (h of list; track h.cpsId) {
              <li>
                <span
                  ><strong>{{ h.cpsId }}</strong> · received {{ date(h.receivedAt) }}
                  {{ h.caseOpened ? '· case opened' : '' }}</span
                >
                <button type="button" class="ds-btn small" (click)="picked.emit(h.cpsId)">
                  Use {{ h.cpsId }}
                </button>
              </li>
            }
          </ul>
        } @else {
          <p class="ds-muted" role="status">No CPS intake starts with "{{ searched() }}".</p>
        }
      }
    </details>
  `,
  styles: `
    .cps-search {
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
      padding: 0.5rem 0.75rem;
      margin-bottom: 0.75rem;
    }
    summary {
      cursor: pointer;
      font-weight: 600;
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      align-items: flex-end;
    }
    .hits {
      list-style: none;
      padding: 0;
      margin: 0.5rem 0 0;
    }
    .hits li {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      align-items: center;
      justify-content: space-between;
      padding: 0.3rem 0;
      border-bottom: 1px solid var(--border);
    }
  `,
})
export class CpsIdSearchComponent {
  private readonly api = inject(CcwisApi);
  readonly picked = output<string>();
  protected q = '';
  protected readonly open = signal(false);
  protected readonly busy = signal(false);
  protected readonly hits = signal<CpsIdHit[] | null>(null);
  protected readonly searched = signal('');
  protected readonly problem = signal<string | null>(null);
  protected readonly date = shortDate;

  protected async find(): Promise<void> {
    const q = this.q.trim();
    if (q.length < 2) return;
    this.busy.set(true);
    this.problem.set(null);
    try {
      this.hits.set(await this.api.cpsIds(q));
      this.searched.set(q);
    } catch (e) {
      this.problem.set(toProblem(e).message);
    } finally {
      this.busy.set(false);
    }
  }
}
