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
import { AlertComponent, shortDate, StatusChipComponent } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { agencyToday } from '../../core/session/session.service';
import { CodeLabels, statusOf } from '../../shared/labels';

interface Disclosure {
  id: string;
  caseId: string;
  tribe: string;
  kind: string;
  contents: string[];
  requestedOn: string;
  dueOn: string | null;
  status: string;
  note: string | null;
  decisionNote: string | null;
  method: string | null;
  disclosedOn: string | null;
  dataAgreementRef: string | null;
}

const STATUS: Record<string, string> = {
  requested: 'Requested by the tribe',
  submitted: 'Waiting for the supervisor',
  approved: 'Ready to share',
  returned: 'Returned for changes',
  disclosed: 'Shared with the tribe',
};

/**
 * Records shared with the child's tribe (increment 79; Q22-1): the tribe's requests for the agency
 * case file (Minn. Stat. 260.771 subd. 2d) or the placement record (25 CFR 23.141, 14 days), and the
 * records that follow a transfer to tribal court (25 CFR 23.119); the supervisor's approval when the
 * agency requires it; what was shared, how and when.
 */
@Component({
  selector: 'ccwis-icwa-records',
  imports: [FormsModule, AlertComponent, StatusChipComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="transfer" [attr.aria-labelledby]="'rec-h-' + childId()">
      <h4 class="h4" [id]="'rec-h-' + childId()">Records shared with the tribe</h4>
      @if (problem(); as p) {
        <ds-alert type="error" heading="That did not work" [reference]="p.reference">
          @for (d of p.details; track $index) {
            <p>{{ d.message }}</p>
          } @empty {
            <p>{{ p.message }}</p>
          }
        </ds-alert>
      }
      @for (r of items(); track r.id) {
        <article class="episode" [attr.aria-labelledby]="'rec-' + r.id">
          <p [id]="'rec-' + r.id">
            <strong>{{ codes.label('disclosure-kind', r.kind) }}</strong> ·
            {{ codes.label('tribe', r.tribe) }} · asked {{ date(r.requestedOn) }}
            @if (r.dueOn && r.status !== 'disclosed') {
              · due {{ date(r.dueOn) }}
            }
            <ds-status-chip [label]="label(r.status)" [tone]="statusOf(tone(r.status)).tone" />
          </p>
          <p class="ds-muted">{{ contentsLabel(r) }}</p>
          @if (r.status === 'disclosed') {
            <p class="ds-muted">
              Shared {{ date(r.disclosedOn!) }} by {{ codes.label('disclosure-method', r.method!) }}
              {{ r.dataAgreementRef ? '· data agreement ' + r.dataAgreementRef : '' }}
            </p>
          }
          @if (r.decisionNote && r.status === 'returned') {
            <p class="ds-muted">Returned: {{ r.decisionNote }}</p>
          }
          @if (canWork() && (r.status === 'requested' || r.status === 'returned')) {
            <button type="button" class="ds-btn small" [disabled]="busy()" (click)="submit(r)">
              Send for release<span class="sr-only"> of {{ codes.label('disclosure-kind', r.kind) }}</span>
            </button>
          }
          @if (canWork() && r.status === 'approved') {
            @let f = releaseFor(r);
            <form class="inline" (ngSubmit)="release(r)">
              <fieldset class="ds-form-panel">
                <legend>Record what was shared</legend>
                <div class="ds-field">
                  <label [for]="'rl-m-' + r.id">How</label>
                  <select [id]="'rl-m-' + r.id" name="method" [(ngModel)]="f.method">
                    <option value="">Choose…</option>
                    @for (o of codes.options('disclosure-method'); track o.key) {
                      <option [value]="o.key">{{ o.label }}</option>
                    }
                  </select>
                </div>
                <div class="ds-field">
                  <label [for]="'rl-d-' + r.id">Shared on</label>
                  <input
                    [id]="'rl-d-' + r.id"
                    name="on"
                    type="date"
                    [max]="today"
                    [(ngModel)]="f.disclosedOn"
                  />
                </div>
                <div class="ds-field">
                  <label [for]="'rl-a-' + r.id">Tribe's data-protection agreement (if any)</label>
                  <input [id]="'rl-a-' + r.id" name="dpa" maxlength="200" [(ngModel)]="f.dataAgreementRef" />
                </div>
                <button type="submit" class="ds-btn" [disabled]="busy() || !f.method || !f.disclosedOn">
                  Record the release
                </button>
              </fieldset>
            </form>
          }
        </article>
      } @empty {
        <p class="ds-muted">No records requested by a tribe.</p>
      }
      @if (canWork()) {
        <form class="inline" (ngSubmit)="request()">
          <fieldset class="ds-form-panel">
            <legend>A tribe asks for records</legend>
            <div class="ds-field">
              <label [for]="'rq-t-' + childId()">Tribe</label>
              <select [id]="'rq-t-' + childId()" name="tribe" [(ngModel)]="draft.tribe">
                <option value="">Choose…</option>
                @for (o of codes.options('tribe'); track o.key) {
                  <option [value]="o.key">{{ o.label }}</option>
                }
              </select>
            </div>
            <div class="ds-field">
              <label [for]="'rq-k-' + childId()">Records asked for</label>
              <select [id]="'rq-k-' + childId()" name="kind" [(ngModel)]="draft.kind">
                <option value="">Choose…</option>
                @for (o of codes.options('disclosure-kind'); track o.key) {
                  <option [value]="o.key">{{ o.label }}</option>
                }
              </select>
            </div>
            <fieldset class="checks">
              <legend>What will be shared</legend>
              @for (o of codes.options('disclosure-content'); track o.key) {
                <label>
                  <input
                    type="checkbox"
                    [name]="'c-' + o.key"
                    [checked]="draft.contents.includes(o.key)"
                    (change)="toggle(o.key)"
                  />
                  {{ o.label }}
                </label>
              }
            </fieldset>
            <div class="ds-field">
              <label [for]="'rq-d-' + childId()">Asked on</label>
              <input
                [id]="'rq-d-' + childId()"
                name="on"
                type="date"
                [max]="today"
                [(ngModel)]="draft.requestedOn"
              />
            </div>
            <button
              type="submit"
              class="ds-btn"
              [disabled]="busy() || !draft.tribe || !draft.kind || !draft.contents.length"
            >
              Record the request
            </button>
          </fieldset>
        </form>
      }
    </section>
  `,
  styleUrl: './icwa.css',
})
export class IcwaRecordsComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly childId = input.required<string>();
  readonly caseId = input.required<string>();
  readonly canWork = input(false);
  readonly changed = output<string>();

  protected readonly items = signal<Disclosure[]>([]);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly date = shortDate;
  protected readonly statusOf = statusOf;
  protected readonly today = agencyToday();
  protected readonly label = (s: string) => STATUS[s] ?? s;
  protected readonly tone = (s: string) =>
    s === 'disclosed' ? 'approved' : s === 'returned' ? 'returned' : 'submitted';
  protected draft = this.empty();
  protected releases: Record<string, { method: string; disclosedOn: string; dataAgreementRef: string }> = {};

  private empty() {
    return { tribe: '', kind: '', contents: [] as string[], requestedOn: agencyToday() };
  }

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  private async load(): Promise<void> {
    try {
      const all = await this.api.icwaGet<Disclosure[]>(`children/${this.childId()}/disclosures`);
      this.items.set(all.filter((d) => d.caseId === this.caseId()));
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected contentsLabel(r: Disclosure): string {
    return r.contents.map((c) => this.codes.label('disclosure-content', c)).join('; ');
  }

  protected toggle(key: string): void {
    const c = this.draft.contents;
    this.draft.contents = c.includes(key) ? c.filter((x) => x !== key) : [...c, key];
  }

  protected releaseFor(r: Disclosure) {
    return (this.releases[r.id] ??= { method: '', disclosedOn: agencyToday(), dataAgreementRef: '' });
  }

  protected request = () =>
    this.run(async () => {
      await this.api.icwaPost(`children/${this.childId()}/disclosures`, {
        caseId: this.caseId(),
        ...this.draft,
      });
      this.draft = this.empty();
      return 'Records request recorded.';
    });

  protected submit = (r: Disclosure) =>
    this.run(async () => {
      await this.api.icwaPost(`disclosures/${r.id}/submit`, {});
      return 'Records request sent for release.';
    });

  protected release = (r: Disclosure) =>
    this.run(async () => {
      const f = this.releaseFor(r);
      await this.api.icwaPost(`disclosures/${r.id}/release`, {
        method: f.method,
        disclosedOn: f.disclosedOn,
        ...(f.dataAgreementRef.trim() ? { dataAgreementRef: f.dataAgreementRef } : {}),
      });
      delete this.releases[r.id];
      return 'Release to the tribe recorded.';
    });

  private async run(work: () => Promise<string>): Promise<void> {
    this.problem.set(null);
    this.busy.set(true);
    try {
      const message = await work();
      await this.load();
      this.changed.emit(message);
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
