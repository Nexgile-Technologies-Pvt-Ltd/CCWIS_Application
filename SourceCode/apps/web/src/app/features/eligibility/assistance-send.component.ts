import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  type OnInit,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import type { FormDefinition, FormResponse } from '@ccwis/engine-forms';
import {
  AlertComponent,
  FormRendererComponent,
  PageHeaderComponent,
  shortDate,
  SignaturePadComponent,
} from '@ccwis/design/angular';
import type { AcaContext } from '../../core/api/assistance-types';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels } from '../../shared/labels';

/**
 * The case worker sends the Applicable Child Assessment (increment 171; mapping rows 331–378,
 * S3 Adoption r72: "Send to IV-E Supervisor") with the case worker's signature and date, or the
 * guardianship assistance request (FD 13: once the guardianship agreement has been signed).
 * Increment 183 (re-walk IVE-AA-6, AA-8, AA-10): the child's birth date (auto) and the age phase-in
 * by federal fiscal year, "Can the child be returned" set to No from a recorded TPR, the case
 * worker's name, a required signature and date, and the "Resubmission of Request" block when the
 * assessment was sent before and is not yet with the IV-E supervisor.
 */
@Component({
  selector: 'ccwis-assistance-send',
  imports: [
    FormsModule,
    RouterLink,
    AlertComponent,
    FormRendererComponent,
    PageHeaderComponent,
    SignaturePadComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './ive-page.component.css',
  template: `
    <ds-page-header
      [title]="
        program() === 'adoption' ? 'Applicable Child Assessment' : 'Guardianship assistance (Title IV-E)'
      "
      subtitle="Sent to the IV-E supervisor, who assigns a IV-E specialist."
      [crumbs]="[
        { label: 'Workspace', link: '/app/home' },
        { label: 'Service case', link: '/app/casework/cases/' + case() },
        { label: 'Send to the IV-E supervisor' },
      ]"
    />
    <div aria-live="polite">
      @if (sent()) {
        <ds-alert type="success">
          Sent to the IV-E supervisor. <a [routerLink]="['/app/casework/cases', case()]">Back to the case</a>
        </ds-alert>
      }
    </div>
    @if (problem(); as p) {
      <ds-alert type="error" heading="That did not work" [reference]="p.reference">
        <p>{{ p.message }}</p>
        @for (x of p.details; track $index) {
          <p>{{ x.field ? x.field + ': ' : '' }}{{ x.message }}</p>
        }
      </ds-alert>
    }
    @if (locked(); as l) {
      <ds-alert type="info">{{ l }}</ds-alert>
    }
    @if (!sent() && !locked()) {
      @if (program() === 'adoption' && ctx(); as c) {
        <section class="ds-card ds-banded block" aria-labelledby="cs-h">
          <header><h2 id="cs-h">A. Child Status Information</h2></header>
          <div class="ds-card-body">
            <dl class="ds-dl facts">
              <div>
                <dt>Child</dt>
                <dd>{{ c.child?.name }} ({{ c.child?.personNumber }})</dd>
              </div>
              <div>
                <dt>Child Birth Date (auto)</dt>
                <dd>
                  {{ c.child?.birthDate ? date(c.child?.birthDate ?? '') : 'Not recorded on the person' }}
                </dd>
              </div>
            </dl>
            <table class="results">
              <caption class="h3">
                Child age: the age the child must reach by the end of the federal fiscal year the agreement is
                signed in
              </caption>
              <thead>
                <tr>
                  <th scope="col">Agreement signed from</th>
                  <th scope="col">to</th>
                  <th scope="col">Applicable from age</th>
                </tr>
              </thead>
              <tbody>
                @for (r of c.ageTable; track r.from) {
                  <tr>
                    <td>{{ date(r.from) }}</td>
                    <td>{{ r.to >= '2999' ? 'onward' : date(r.to) }}</td>
                    <td>{{ r.minAge }}</td>
                  </tr>
                }
              </tbody>
            </table>
            @if (c.tprOn) {
              <p class="ds-muted">
                Can the child be returned to the home of the parent: No – TPR Granted on Court Ordered Date
                {{ date(c.tprOn) }}.
              </p>
            }
          </div>
        </section>
      }
      <section class="ds-card ds-banded block" aria-labelledby="sd-h">
        <header>
          <h2 id="sd-h">{{ resubmission() ? 'Resubmission of Request' : 'Case Worker Details' }}</h2>
        </header>
        <div class="ds-card-body">
          <dl class="ds-dl facts">
            <div>
              <dt>Caseworker Name</dt>
              <dd>{{ ctx()?.caseworkerName || 'You' }}</dd>
            </div>
          </dl>
          <p class="h3">Caseworker Signature <span class="ds-req">(required)</span></p>
          <ds-signature-pad
            [label]="'Caseworker signature drawing area'"
            [width]="360"
            [height]="110"
            (drawn)="signature = $event"
          />
          <div class="ds-field">
            <label for="sd-date">Date <span class="ds-req">(required)</span></label>
            <input id="sd-date" type="date" [(ngModel)]="signedOn" />
          </div>
        </div>
      </section>
      @if (program() === 'adoption') {
        @if (form(); as f) {
          <section class="ds-card ds-banded block" aria-labelledby="aca-h">
            <header><h2 id="aca-h">Applicable Child Assessment</h2></header>
            <div class="ds-card-body">
              <ds-form-renderer
                [definition]="f"
                [options]="options()"
                [initial]="initial()"
                [submitLabel]="'Send to IV-E Supervisor'"
                [busy]="busy()"
                (submitted)="send($event)"
              />
            </div>
          </section>
        }
      } @else {
        <button type="button" class="ds-btn primary block" [disabled]="busy()" (click)="send({})">
          Send to IV-E supervisor
        </button>
      }
    }
  `,
})
export class AssistanceSendComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly codes = inject(CodeLabels);
  readonly program = input<string>('adoption');
  readonly case = input<string>('');
  readonly child = input<string>('');
  protected readonly form = signal<FormDefinition | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly sent = signal(false);
  protected readonly ctx = signal<AcaContext | null>(null);
  protected readonly date = shortDate;
  protected readonly resubmission = computed(() => !!this.ctx()?.prior?.resubmittable);
  /** Why the assessment cannot be sent again (it is with or approved by the IV-E supervisor). */
  protected readonly locked = computed(() => {
    const prior = this.ctx()?.prior;
    if (this.program() !== 'adoption' || !prior || prior.resubmittable || this.sent()) return '';
    return prior.status === 'approved'
      ? 'The IV-E supervisor has approved this assessment; it cannot be resubmitted.'
      : 'The assessment is waiting for the IV-E supervisor; it cannot be resubmitted now.';
  });
  /** An earlier assessment, else "Can the child be returned" No from a recorded TPR (S3 Adoption r72). */
  protected readonly initial = computed(() => {
    const c = this.ctx();
    if (c?.prior?.aca) return c.prior.aca;
    return c?.tprOn
      ? {
          canReturn: 'no',
          returnExplain: `No – TPR Granted on Court Ordered Date – ${shortDate(c.tprOn)}`,
        }
      : {};
  });
  protected signature: string | null = null;
  protected signedOn = '';

  async ngOnInit(): Promise<void> {
    try {
      this.ctx.set(await this.api.acaContext(this.case(), this.child()));
    } catch (err) {
      this.problem.set(toProblem(err));
    }
    if (this.program() !== 'adoption') return;
    const f = (await this.api.form('ive.aca')).definition;
    const tables = [
      ...new Set(f.sections.flatMap((s) => s.fields).flatMap((x) => (x.codeTable ? [x.codeTable] : []))),
    ];
    await this.codes.load(...tables);
    this.form.set(f);
  }

  protected options(): Record<string, { key: string; label: string }[]> {
    const f = this.form();
    if (!f) return {};
    const tables = f.sections.flatMap((s) => s.fields).flatMap((x) => (x.codeTable ? [x.codeTable] : []));
    return Object.fromEntries(tables.map((t) => [t, this.codes.options(t)]));
  }

  protected async send(aca: FormResponse): Promise<void> {
    this.problem.set(null);
    this.busy.set(true);
    try {
      await this.api.assistancePost('', {
        program: this.program() === 'guardianship' ? 'guardianship' : 'adoption',
        caseId: this.case(),
        childPersonId: this.child(),
        ...(this.program() === 'adoption' ? { aca } : {}),
        ...(this.signature ? { signature: this.signature } : {}),
        ...(this.signedOn ? { signedOn: this.signedOn } : {}),
      });
      this.sent.set(true);
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
