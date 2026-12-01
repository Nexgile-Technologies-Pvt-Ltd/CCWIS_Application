import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { shortDate, SignaturePadComponent } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import type { ServiceCaseView } from '../../core/api/casework-types';
import { toProblem } from '../../core/api/api';
import { agencyToday } from '../../core/session/session.service';
import { CodeLabels, personName } from '../../shared/labels';

/**
 * Signatures on a service plan version, CJAMS parity (increment 95): who signed and how — on the
 * pad, a signed copy uploaded, refused or unavailable. Recorded on any version: signatures often
 * follow the supervisor's approval. Increment 151 (CJAMS Signature List, v3 34m22s–34m44s): the
 * supervisor reviewing a pending version captures signatures on it as well.
 */
@Component({
  selector: 'ccwis-plan-signatures',
  imports: [FormsModule, SignaturePadComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let p = case().plan;
    @if (p) {
      <section class="block" aria-labelledby="ps-h">
        <h3 class="h3" id="ps-h">Signatures on version {{ p.versionNo }}</h3>
        @if (problem(); as e) {
          <p class="ds-error" role="alert">{{ e }}</p>
        }
        <ul class="items">
          @for (s of p.signatures ?? []; track s.id) {
            <li>
              <strong>{{ s.name }}</strong>
              <span class="ds-muted">
                · {{ codes.label('plan-signer-type', s.signerType) }} ·
                {{ codes.label('signature-method', s.method) }} · {{ date(s.signedOn)
                }}{{ s.uploadedReference ? ' · ' + s.uploadedReference : '' }}</span
              >
            </li>
          } @empty {
            <li class="ds-muted">No signatures recorded yet.</li>
          }
        </ul>
        @if (editable() || supervisor()) {
          <form class="ds-stack" (ngSubmit)="save()">
            <div class="row">
              <div class="ds-field">
                <label for="ps-type">Signer <span class="ds-req">(required)</span></label>
                <select id="ps-type" name="psType" [(ngModel)]="draft.signerType" required>
                  <option value="">Choose…</option>
                  @for (o of codes.options('plan-signer-type'); track o.key) {
                    <option [value]="o.key">{{ o.label }}</option>
                  }
                </select>
              </div>
              <div class="ds-field">
                <label for="ps-person">Person on the case</label>
                <select
                  id="ps-person"
                  name="psPerson"
                  [ngModel]="draft.personId"
                  (ngModelChange)="pick($event)"
                >
                  <option value="">Not on the case</option>
                  @for (m of case().members; track m.personId) {
                    <option [value]="m.personId">{{ name(m.person) }}</option>
                  }
                </select>
              </div>
              <div class="ds-field">
                <label for="ps-name">Name <span class="ds-req">(required)</span></label>
                <input id="ps-name" name="psName" [(ngModel)]="draft.name" required />
              </div>
              <div class="ds-field">
                <label for="ps-on">Date <span class="ds-req">(required)</span></label>
                <input id="ps-on" name="psOn" type="date" [(ngModel)]="draft.signedOn" required />
              </div>
              <div class="ds-field">
                <label for="ps-method">How <span class="ds-req">(required)</span></label>
                <select id="ps-method" name="psMethod" [(ngModel)]="draft.method" required>
                  <option value="">Choose…</option>
                  @for (o of codes.options('signature-method'); track o.key) {
                    <option [value]="o.key">{{ o.label }}</option>
                  }
                </select>
              </div>
            </div>
            @if (draft.method === 'drawn') {
              <ds-signature-pad label="Signature drawing area" (drawn)="drawn = $event" />
            }
            @if (draft.method === 'uploaded') {
              <div class="ds-field">
                <label for="ps-ref"
                  >Where the signed copy is filed <span class="ds-req">(required)</span></label
                >
                <input id="ps-ref" name="psRef" [(ngModel)]="draft.uploadedReference" />
              </div>
            }
            <div class="ds-field">
              <label for="ps-cm">Comments</label>
              <input id="ps-cm" name="psCm" [(ngModel)]="draft.comments" />
            </div>
            <button
              type="submit"
              class="ds-btn"
              [disabled]="busy() || !draft.signerType || !draft.method || draft.name.trim().length < 2"
            >
              Record the signature
            </button>
          </form>
        }
      </section>
    }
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
export class PlanSignaturesComponent {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly case = input.required<ServiceCaseView>();
  readonly editable = input(false);
  /** Increment 151 (CJAMS): the supervisor reviewing the pending version captures signatures too. */
  readonly supervisor = input(false);
  readonly changed = output<string>();

  protected readonly busy = signal(false);
  protected readonly problem = signal('');
  protected readonly date = shortDate;
  protected readonly name = personName;
  protected draft = this.blank();
  protected drawn: string | null = null;

  constructor() {
    void this.codes.load('plan-signer-type', 'signature-method');
  }

  protected pick(personId: string): void {
    this.draft.personId = personId;
    const m = this.case().members.find((x) => x.personId === personId);
    if (m) this.draft.name = personName(m.person);
  }

  protected async save(): Promise<void> {
    const d = this.draft;
    this.busy.set(true);
    this.problem.set('');
    try {
      const path = this.editable() ? 'signatures' : 'supervisor-signatures';
      await this.api.casework(`plans/${this.case().plan!.id}/${path}`, {
        signerType: d.signerType,
        ...(d.personId ? { personId: d.personId } : {}),
        name: d.name.trim(),
        signedOn: d.signedOn,
        method: d.method,
        ...(d.method === 'drawn' && this.drawn ? { drawnImage: this.drawn } : {}),
        ...(d.method === 'uploaded' && d.uploadedReference.trim()
          ? { uploadedReference: d.uploadedReference.trim() }
          : {}),
        ...(d.comments.trim() ? { comments: d.comments.trim() } : {}),
      });
      this.draft = this.blank();
      this.drawn = null;
      this.changed.emit('Signature recorded.');
    } catch (err) {
      const p = toProblem(err);
      this.problem.set([p.message, ...p.details.map((x) => x.message)].join(' '));
    } finally {
      this.busy.set(false);
    }
  }

  private blank() {
    return {
      signerType: '',
      personId: '',
      name: '',
      signedOn: agencyToday(),
      method: '',
      uploadedReference: '',
      comments: '',
    };
  }
}
