import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  type OnChanges,
  type OnInit,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlertComponent, IconComponent, shortDate } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { agencyToday } from '../../core/session/session.service';
import { CodeLabels } from '../../shared/labels';
import type { CourtView, PetitionView } from './court-types';

/** Increment 241 (spec part B §B2): the message after the petition details are saved. */
export const PETITION_SAVED = 'Petition details saved successfully';

/**
 * Increment 189 (ADP-9, GAP-12; img8, S-ADP r52-53, MAP r643-650): the Petition Details. The
 * petition is for one or more children (one petition each, filed together), names other clients,
 * the child's attorney, the agency attorney and a witness.
 * Increment 241 (OOH-11; spec part B §B2 Petition): the first petition type (Shelter) is the
 * default; the Court Petition ID is read-only, "To be confirmed", until the court gives it: it is
 * entered on the petition's Edit, with the attorneys, witness and other clients (If-Match).
 */
@Component({
  selector: 'ccwis-court-petition-form',
  imports: [FormsModule, AlertComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let c = court();
    @let e = editing();
    @if (problem(); as p) {
      <ds-alert type="error" heading="That did not work" [reference]="p.reference">
        <p>{{ p.message }}</p>
        @for (d of p.details; track $index) {
          <p>{{ d.message }}</p>
        }
      </ds-alert>
    }
    <form class="sub" (ngSubmit)="save()">
      <fieldset class="ds-form-panel ds-form-group">
        <legend id="pt-legend" tabindex="-1">
          <ds-icon name="account_balance" [size]="20" />
          {{ e ? 'Edit petition details' : 'Add petition details' }}
        </legend>
        @if (e) {
          <dl class="ds-dl facts">
            <div>
              <dt>Petition for child</dt>
              <dd>{{ e.childName }}</dd>
            </div>
            <div>
              <dt>Type of petition</dt>
              <dd>{{ codes.label('petition-type', e.type) }}</dd>
            </div>
            <div>
              <dt>Petition date</dt>
              <dd>{{ date(e.filedOn) }}</dd>
            </div>
            <div>
              <dt>Court</dt>
              <dd>{{ e.court }}</dd>
            </div>
          </dl>
          <div class="ds-field">
            <label for="pt-docket">Court petition ID</label>
            <input id="pt-docket" name="docket" maxlength="60" [(ngModel)]="f.docket" />
          </div>
        } @else {
          <fieldset class="checks">
            <legend>Petition for child <span class="ds-req">(required)</span></legend>
            @for (x of c.children; track x.id) {
              <label class="ds-check"
                ><input
                  type="checkbox"
                  [name]="'pt-c-' + x.id"
                  [ngModel]="children.has(x.id)"
                  (ngModelChange)="toggle(children, x.id, $event)"
                />
                {{ x.name }}</label
              >
            }
          </fieldset>
          <div class="ds-field">
            <label for="pt-type">Type of petition <span class="ds-req">(required)</span></label>
            <select
              id="pt-type"
              name="type"
              [ngModel]="f.type || firstType()"
              (ngModelChange)="f.type = $event"
            >
              @for (x of codes.options('petition-type'); track x.key) {
                <option [value]="x.key">{{ x.label }}</option>
              }
            </select>
          </div>
          <div class="ds-field">
            <label for="pt-on">Petition date <span class="ds-req">(required)</span></label>
            <input id="pt-on" type="date" name="on" [(ngModel)]="f.filedOn" required />
          </div>
          <div class="ds-field">
            <label for="pt-court">Court <span class="ds-req">(required)</span></label>
            <input id="pt-court" name="court" [(ngModel)]="f.court" required />
          </div>
          <div class="ds-field">
            <label for="pt-docket-ro">Court petition ID</label>
            <input
              id="pt-docket-ro"
              name="docketReadOnly"
              value="To be confirmed"
              readonly
              aria-describedby="pt-docket-hint"
            />
            <p id="pt-docket-hint" class="ds-hint">
              Given by the court after filing. Enter it later with Edit in the petition list.
            </p>
          </div>
        }
        @if (others().length) {
          <fieldset class="checks">
            <legend>Other clients named on the petition</legend>
            @for (x of others(); track x.id) {
              <label class="ds-check"
                ><input
                  type="checkbox"
                  [name]="'pt-o-' + x.id"
                  [ngModel]="otherClients.has(x.id)"
                  (ngModelChange)="toggle(otherClients, x.id, $event)"
                />
                {{ x.name }}</label
              >
            }
          </fieldset>
        }
        <div class="ds-field">
          <label for="pt-ca">Child's attorney</label>
          <input id="pt-ca" name="childAttorney" maxlength="200" [(ngModel)]="f.childAttorney" />
        </div>
        <div class="ds-field">
          <label for="pt-la">Name of the agency attorney</label>
          <input id="pt-la" name="ldssAttorney" maxlength="200" [(ngModel)]="f.ldssAttorney" />
        </div>
        <div class="ds-field">
          <label for="pt-w">Witness name</label>
          <input id="pt-w" name="witness" maxlength="200" [(ngModel)]="f.witness" />
        </div>
        <div class="row ds-form-actions">
          @if (e) {
            <button type="button" class="ds-btn" (click)="cancelled.emit()">
              <ds-icon name="close" [size]="18" /> Cancel
            </button>
          }
          <button
            type="submit"
            class="ds-btn primary"
            [disabled]="busy() || (!e && (!children.size || f.court.trim().length < 2))"
          >
            <ds-icon name="check" [size]="18" /> Save
          </button>
        </div>
      </fieldset>
    </form>
  `,
  styleUrl: './court-section.component.css',
})
export class CourtPetitionFormComponent implements OnInit, OnChanges {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly court = input.required<CourtView>();
  /** Increment 241: the petition whose details are edited; null adds a petition. */
  readonly editing = input<PetitionView | null>(null);
  readonly saved = output<string>();
  readonly cancelled = output<void>();

  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly date = shortDate;
  protected children = new Set<string>();
  protected otherClients = new Set<string>();
  protected f = this.blank();

  ngOnInit(): void {
    if (!this.f.type) this.f.type = this.firstType();
  }

  ngOnChanges(): void {
    const e = this.editing();
    this.problem.set(null);
    if (!e) return;
    this.children = new Set([e.childPersonId]);
    this.otherClients = new Set((e.otherClients ?? []).map((o) => o.id));
    const d = e.details ?? {};
    this.f = {
      ...this.blank(),
      type: e.type,
      docket: e.docketNumber ?? '',
      childAttorney: d.childAttorney ?? '',
      ldssAttorney: d.ldssAttorney ?? '',
      witness: d.witness ?? '',
    };
  }

  /** People on the case who are not one of the petition's children. */
  protected others() {
    return (this.court().members ?? []).filter((m) => !this.children.has(m.id));
  }

  protected toggle(set: Set<string>, id: string, on: boolean): void {
    if (on) set.add(id);
    else set.delete(id);
    if (set === this.children) this.otherClients.delete(id);
  }

  protected async save(): Promise<void> {
    this.problem.set(null);
    this.busy.set(true);
    const e = this.editing();
    try {
      const details = Object.fromEntries(
        (['childAttorney', 'ldssAttorney', 'witness'] as const)
          .filter((k) => this.f[k].trim())
          .map((k) => [k, this.f[k].trim()]),
      );
      if (e)
        await this.api.courtPut(
          `petitions/${e.id}`,
          { docketNumber: this.f.docket.trim(), otherClientPersonIds: [...this.otherClients], details },
          e.version ?? 0,
        );
      else
        await this.api.courtPost(`cases/${this.court().caseId}/petitions`, {
          childPersonIds: [...this.children],
          otherClientPersonIds: [...this.otherClients],
          type: this.f.type || this.firstType(),
          filedOn: this.f.filedOn,
          court: this.f.court,
          details,
        });
      this.children = new Set();
      this.otherClients = new Set();
      this.f = this.blank();
      this.saved.emit(PETITION_SAVED);
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }

  /** Increment 241 (OOH-11): the first petition type of the agency's list (Shelter by default). */
  protected firstType(): string {
    return this.codes.options('petition-type')[0]?.key ?? '';
  }

  private blank() {
    return {
      type: this.firstType(),
      filedOn: agencyToday(),
      court: '',
      docket: '',
      childAttorney: '',
      ldssAttorney: '',
      witness: '',
    };
  }
}
