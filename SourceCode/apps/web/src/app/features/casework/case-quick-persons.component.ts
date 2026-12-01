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
import { AlertComponent, BadgeComponent } from '@ccwis/design/angular';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CcwisApi, type ServiceCaseView } from '../../core/api/ccwis-api';
import { AddPersonComponent } from '../../shared/add-person.component';
import { CodeLabels } from '../../shared/labels';

/** Increment 190 (ROH-27): an intake quick person card on the service case. */
export interface CaseQuickPerson {
  readonly id: string;
  readonly version: number;
  readonly givenName: string;
  readonly familyName: string;
  readonly birthDate: string | null;
  readonly age: number | null;
  readonly sex: string | null;
  readonly roles: readonly string[];
  readonly status: 'open' | 'removal-requested' | 'completed' | 'removed';
  readonly personId: string | null;
  readonly removalReason: string | null;
}

const STATUS: Record<CaseQuickPerson['status'], string> = {
  open: 'To complete',
  'removal-requested': 'Removal waiting for the supervisor',
  completed: 'Completed',
  removed: 'Removed',
};

/**
 * Increment 190 (ROH-27; CJAMS Risk of Harm document, Note under image7, and the case "Quick Person
 * History" sub tab): the intake's quick person cards on the service case. The family worker
 * completes a card (finds or adds the person, who joins the case) or asks the supervisor to remove
 * an incorrect one (decided in the approval queue).
 */
@Component({
  selector: 'ccwis-case-quick-persons',
  imports: [FormsModule, AlertComponent, BadgeComponent, AddPersonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (cards().length) {
      <section class="ds-card" aria-labelledby="qph-h">
        <header><h2 id="qph-h">Quick Person History</h2></header>
        <div class="ds-card-body">
          @if (problem(); as p) {
            <ds-alert type="error" heading="That did not work" [reference]="p.reference">
              <p>{{ p.message }}</p>
            </ds-alert>
          }
          <ul class="cards">
            @for (q of cards(); track q.id) {
              <li>
                <strong>{{ q.givenName }} {{ q.familyName }}</strong>
                <span class="ds-muted">
                  {{
                    q.birthDate ? 'born ' + q.birthDate : q.age !== null ? 'about ' + q.age + ' years' : ''
                  }}
                </span>
                @for (r of q.roles; track r) {
                  <ds-badge tone="neutral">{{ codes.label('participant-role', r) }}</ds-badge>
                }
                <ds-badge [tone]="q.status === 'open' ? 'warning' : 'neutral'">{{
                  status[q.status]
                }}</ds-badge>
                @if (q.removalReason && q.status !== 'completed') {
                  <span class="ds-muted small">Reason: {{ q.removalReason }}</span>
                }
                @if (canWork() && q.status === 'open') {
                  <div class="actions">
                    <ccwis-add-person
                      roleTable="case-member-role"
                      [label]="'Complete ' + q.givenName + ' ' + q.familyName"
                      [heading]="'Complete the quick person card: ' + q.givenName + ' ' + q.familyName"
                      [prefill]="{ givenName: q.givenName, familyName: q.familyName, birthDate: q.birthDate }"
                      [busy]="busy()"
                      (added)="complete(q, $event)"
                    />
                    @if (removing() === q.id) {
                      <div class="ds-field">
                        <label [for]="'qp-why-' + q.id"
                          >Why is this card incorrect? <span class="ds-req">(required)</span></label
                        >
                        <textarea [id]="'qp-why-' + q.id" rows="2" [(ngModel)]="reason"></textarea>
                      </div>
                      <button
                        type="button"
                        class="ds-btn small primary"
                        [disabled]="busy() || reason.trim().length < 5"
                        (click)="requestRemoval(q)"
                      >
                        Send the removal to the supervisor
                      </button>
                      <button type="button" class="ds-btn small" (click)="removing.set(null)">Cancel</button>
                    } @else {
                      <button type="button" class="ds-btn small danger" (click)="removing.set(q.id)">
                        Remove<span class="sr-only"> {{ q.givenName }} {{ q.familyName }}</span>
                      </button>
                    }
                  </div>
                }
              </li>
            }
          </ul>
        </div>
      </section>
    }
  `,
  styles: `
    .cards {
      list-style: none;
      padding: 0;
      margin: 0;
      display: grid;
      gap: 0.75rem;
    }
    .cards li {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      align-items: center;
      border-bottom: 1px solid var(--border);
      padding-bottom: 0.5rem;
    }
    .actions {
      flex-basis: 100%;
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
      align-items: flex-start;
    }
  `,
})
export class CaseQuickPersonsComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly case = input.required<ServiceCaseView>();
  readonly changed = output<string>();

  protected readonly cards = signal<CaseQuickPerson[]>([]);
  protected readonly busy = signal(false);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly removing = signal<string | null>(null);
  protected readonly status = STATUS;
  protected reason = '';

  protected canWork(): boolean {
    return this.case().isFamilyWorker && this.case().status === 'open';
  }

  async ngOnInit(): Promise<void> {
    void this.codes.load('participant-role', 'case-member-role', 'person-role');
    await this.load();
  }

  private async load(): Promise<void> {
    try {
      this.cards.set(await this.api.caseworkGet<CaseQuickPerson[]>(`cases/${this.case().id}/quick-persons`));
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected complete(q: CaseQuickPerson, e: { personId: string; roles: string[]; personRole: string }) {
    return this.act(
      () => this.api.casework(`cases/${this.case().id}/quick-persons/${q.id}/complete`, e),
      `${q.givenName} ${q.familyName} completed and on the case.`,
    );
  }

  protected requestRemoval(q: CaseQuickPerson) {
    return this.act(async () => {
      await this.api.casework(`cases/${this.case().id}/quick-persons/${q.id}/request-removal`, {
        reason: this.reason.trim(),
      });
      this.removing.set(null);
      this.reason = '';
    }, 'The removal is waiting for the supervisor.');
  }

  private async act(work: () => Promise<unknown>, message: string): Promise<void> {
    this.busy.set(true);
    this.problem.set(null);
    try {
      await work();
      await this.load();
      this.changed.emit(message);
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
