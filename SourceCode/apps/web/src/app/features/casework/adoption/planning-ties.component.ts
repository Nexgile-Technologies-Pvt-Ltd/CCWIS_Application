import {
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  effect,
  inject,
  input,
  type OnInit,
  output,
  signal,
  untracked,
  viewChild,
  viewChildren,
} from '@angular/core';
import { FormsModule, NgForm } from '@angular/forms';
import { AlertComponent, IconComponent } from '@ccwis/design/angular';
import type { AdoptionStepperView, TieProvider } from '../../../core/api/adoption-types';
import { CcwisApi } from '../../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../../core/api/api';
import { CodeLabels } from '../../../shared/labels';
import { keepEdits, rowsOf, saveSection, type SubStepSaved } from './planning-save';

interface Tie {
  source: 'provider' | 'other';
  providerId: string | null;
  providerExternalId: string | null;
  placementStructure: string | null;
  name: string;
  relationship: string | null;
  importance: string | null;
}
const BLANK_QUERY = { firstName: '', lastName: '', providerName: '', providerId: '', zip: '' };

/**
 * Increment 281 (ADP1-37…ADP1-39, ADP2-1…ADP2-4, ADP3-9): Emotional ties. The circumstances of the
 * child, notes, and the significant emotional ties: "Add" opens "Add emotional ties" — a provider
 * found with the provider search (one row per placement structure the provider is approved for, as
 * in the video) or another person by name, with the relationship to and the importance to the
 * child. Saving a tie saves the sub-step ("Emotional tie saved.").
 */
@Component({
  selector: 'ccwis-planning-ties',
  imports: [FormsModule, AlertComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './planning-substep.css',
  template: `
    <form (ngSubmit)="save(false)" (input)="touch()" (change)="touch()">
      <fieldset class="ds-form-group" [disabled]="!editable()">
        <legend><ds-icon name="favorite" [size]="20" />Circumstances of the child</legend>
        <label class="ds-check"
          ><input type="checkbox" name="lr" [(ngModel)]="m.livingWithResource" /> Child is living with
          resource parent(s), relative(s) or friends and the local department holds custody</label
        >
        <label class="ds-check"
          ><input type="checkbox" name="fc" [(ngModel)]="m.familyCommitted" /> Prospective adoptive family is
          deeply committed to the child</label
        >
        <div class="ds-field">
          <label for="pt-notes">Notes</label>
          <textarea id="pt-notes" name="notes" rows="3" [(ngModel)]="m.tiesNotes"></textarea>
        </div>
      </fieldset>

      <div class="grid-head">
        <h3 id="pt-grid-h">Significant emotional ties</h3>
        @if (editable()) {
          <button type="button" class="ds-btn" (click)="openAdd()">
            <ds-icon name="add" [size]="18" /> Add
          </button>
        }
      </div>
      <div class="table-wrap">
        <table aria-labelledby="pt-grid-h">
          <thead>
            <tr>
              <th scope="col">Provider ID</th>
              <th scope="col">Name</th>
              <th scope="col">Relationship to child</th>
              <th scope="col">Importance to child</th>
              @if (editable()) {
                <th scope="col">Action</th>
              }
            </tr>
          </thead>
          <tbody>
            @for (t of ties(); track $index) {
              <tr>
                <td>{{ t.providerExternalId ?? '—' }}</td>
                <td>
                  {{ t.name }}
                  @if (t.placementStructure) {
                    <span class="ds-muted">
                      · {{ codes.label('placement-structure', t.placementStructure) }}</span
                    >
                  }
                </td>
                <td>{{ t.relationship }}</td>
                <td>{{ t.importance }}</td>
                @if (editable()) {
                  <td class="row-actions">
                    <button type="button" class="ds-btn" (click)="openAdd($index)">
                      <ds-icon name="edit" [size]="16" /> Edit<span class="sr-only"> {{ t.name }}</span>
                    </button>
                    <button type="button" class="ds-btn danger" (click)="remove($index)">
                      <ds-icon name="delete" [size]="16" /> Remove<span class="sr-only"> {{ t.name }}</span>
                    </button>
                  </td>
                }
              </tr>
            } @empty {
              <tr>
                <td [attr.colspan]="editable() ? 5 : 4" class="ds-muted">No emotional ties added</td>
              </tr>
            }
          </tbody>
        </table>
      </div>

      @if (editable()) {
        <div class="actions">
          <button type="button" class="ds-btn primary" [disabled]="busy()" (click)="save(true)">
            <ds-icon name="arrow_forward" [size]="18" /> Save and continue
          </button>
          <button type="submit" class="ds-btn" [disabled]="busy()">Save</button>
        </div>
      }
    </form>

    <dialog #dialog aria-labelledby="pt-add-h">
      <h2 id="pt-add-h">
        Add emotional ties
        <button type="button" class="icon-btn" aria-label="Close" (click)="close()">
          <ds-icon name="close" [size]="20" />
        </button>
      </h2>
      <fieldset class="choice">
        <legend class="sr-only">Who the tie is with</legend>
        <label class="ds-check"
          ><input type="radio" name="src" value="provider" [(ngModel)]="draft.source" /> Provider</label
        >
        <label class="ds-check"
          ><input type="radio" name="src" value="other" [(ngModel)]="draft.source" /> Other</label
        >
      </fieldset>
      @if (draft.source === 'provider') {
        @if (draft.providerId) {
          <p>
            <strong>{{ draft.name }}</strong> · Provider ID {{ draft.providerExternalId }}
            @if (draft.placementStructure) {
              · {{ codes.label('placement-structure', draft.placementStructure) }}
            }
          </p>
        }
        <form class="ds-form-group" (ngSubmit)="search()" aria-label="Provider search">
          <div class="ds-field">
            <label for="pt-fn">First name</label><input id="pt-fn" name="fn" [(ngModel)]="q.firstName" />
          </div>
          <div class="ds-field">
            <label for="pt-ln">Last name</label><input id="pt-ln" name="ln" [(ngModel)]="q.lastName" />
          </div>
          <div class="ds-field">
            <label for="pt-pn">Provider name</label
            ><input id="pt-pn" name="pn" [(ngModel)]="q.providerName" />
          </div>
          <div class="ds-field">
            <label for="pt-pid">Provider ID</label><input id="pt-pid" name="pid" [(ngModel)]="q.providerId" />
          </div>
          <div class="actions">
            <button type="submit" class="ds-btn">
              <ds-icon name="search" [size]="18" /> Search provider
            </button>
          </div>
        </form>
        @if (problem(); as p) {
          <ds-alert type="error" heading="The search did not work"
            ><p>{{ p.message }}</p></ds-alert
          >
        }
        @if (results(); as rows) {
          <div class="table-wrap" role="region" aria-labelledby="pt-res-h" tabindex="0">
            <h3 id="pt-res-h" class="h4">Select provider ({{ rows.length }})</h3>
            <table>
              <thead>
                <tr>
                  <th scope="col">Select</th>
                  <th scope="col">Provider ID</th>
                  <th scope="col">Provider name</th>
                  <th scope="col">Vacancy</th>
                  <th scope="col">Placement structure</th>
                  <th scope="col">Provider category</th>
                </tr>
              </thead>
              <tbody>
                @for (r of rows; track $index) {
                  <tr>
                    <td>
                      <input
                        type="radio"
                        name="pick"
                        [id]="'pt-pick-' + $index"
                        [checked]="picked() === $index"
                        (change)="picked.set($index)"
                        [attr.aria-label]="'Select ' + r.name + ' ' + structure(r)"
                      />
                    </td>
                    <td>{{ r.externalId }}</td>
                    <td>{{ r.name }}</td>
                    <td>{{ r.vacancy }}</td>
                    <td>{{ structure(r) }}</td>
                    <td>{{ r.category ? codes.label('placement-provider-category', r.category) : '' }}</td>
                  </tr>
                } @empty {
                  <tr>
                    <td colspan="6" class="ds-muted">No provider meets the search.</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <div class="actions">
            <button type="button" class="ds-btn" [disabled]="picked() === null" (click)="selectProvider()">
              <ds-icon name="check" [size]="18" /> Select provider
            </button>
          </div>
        }
      } @else {
        <div class="ds-field">
          <label for="pt-oname">Name <span class="ds-req">(required)</span></label>
          <input id="pt-oname" name="oname" autocomplete="off" [(ngModel)]="draft.name" />
        </div>
      }
      <div class="ds-field">
        <label for="pt-rel">Relationship to child</label>
        <textarea id="pt-rel" name="rel" rows="2" [(ngModel)]="draft.relationship"></textarea>
      </div>
      <div class="ds-field">
        <label for="pt-imp">Importance to child</label>
        <textarea id="pt-imp" name="imp" rows="2" [(ngModel)]="draft.importance"></textarea>
      </div>
      <div class="actions">
        <button
          type="button"
          class="ds-btn primary"
          [disabled]="!draft.name.trim() || busy()"
          (click)="addTie()"
        >
          Save
        </button>
        <button type="button" class="ds-btn" (click)="close()">Cancel</button>
      </div>
    </dialog>
  `,
})
export class PlanningTiesComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly view = input.required<AdoptionStepperView>();
  readonly editable = input(false);
  readonly saved = output<SubStepSaved>();
  readonly failed = output<unknown>();
  readonly dirty = output<boolean>();
  /** Saved forms are pristine again, so the app's leave guard does not ask about them. */
  private readonly forms = viewChildren(NgForm);
  protected readonly busy = signal(false);
  protected readonly ties = signal<Tie[]>([]);
  protected readonly results = signal<TieProvider[] | null>(null);
  protected readonly picked = signal<number | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  private editing: number | null = null;
  protected m = { livingWithResource: false, familyCommitted: false, tiesNotes: '' };
  protected draft: Tie = this.blankTie();
  protected q = { ...BLANK_QUERY };
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  constructor() {
    effect(() => {
      const a = this.view().planning?.answers ?? {};
      untracked(() => {
        // Increment 287 (found by the live walk): a view reloaded after an earlier save must not
        // wipe what the worker has typed since (planning-save.ts, keepEdits).
        if (keepEdits(this.forms())) return;
        this.m = {
          livingWithResource: a['livingWithResource'] === true,
          familyCommitted: a['familyCommitted'] === true,
          tiesNotes: String(a['tiesNotes'] ?? ''),
        };
        this.ties.set(rowsOf<Tie>(a['significantTies']));
        this.dirty.emit(false);
      });
    });
  }

  ngOnInit(): void {
    void this.codes.load('placement-structure', 'placement-provider-category').catch(() => undefined);
  }

  private blankTie(): Tie {
    return {
      source: 'provider',
      providerId: null,
      providerExternalId: null,
      placementStructure: null,
      name: '',
      relationship: null,
      importance: null,
    };
  }

  protected structure(r: TieProvider): string {
    return r.placementStructure ? this.codes.label('placement-structure', r.placementStructure) : 'Not given';
  }

  protected touch(): void {
    if (this.editable()) this.dirty.emit(true);
  }

  protected openAdd(index: number | null = null): void {
    this.editing = index;
    const t = index === null ? null : this.ties()[index];
    this.draft = t ? { ...t } : this.blankTie();
    this.q = { ...BLANK_QUERY };
    this.results.set(null);
    this.picked.set(null);
    this.problem.set(null);
    this.dialog().nativeElement.showModal();
  }

  protected close(): void {
    this.dialog().nativeElement.close();
  }

  protected async search(): Promise<void> {
    this.problem.set(null);
    const params = new URLSearchParams(Object.entries(this.q).filter(([, v]) => v.trim()));
    try {
      this.results.set(
        await this.api.caseworkGet<TieProvider[]>(`adoptions/${this.view().id}/tie-providers?${params}`),
      );
      this.picked.set(null);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  /** ADP2-3: the provider picked (its placement structure row) fills the tie. */
  protected selectProvider(): void {
    const r = this.results()?.[this.picked() ?? -1];
    if (!r) return;
    this.draft = {
      ...this.draft,
      providerId: r.providerId,
      providerExternalId: r.externalId,
      placementStructure: r.placementStructure,
      name: r.name,
    };
    this.results.set(null);
  }

  /** ADP2-4: "Emotional tie saved." */
  protected async addTie(): Promise<void> {
    const d = this.draft;
    const row: Tie =
      d.source === 'provider'
        ? {
            ...d,
            name: d.name.trim(),
            relationship: d.relationship || null,
            importance: d.importance || null,
          }
        : {
            ...this.blankTie(),
            source: 'other',
            name: d.name.trim(),
            relationship: d.relationship || null,
            importance: d.importance || null,
          };
    const i = this.editing;
    this.ties.update((list) => (i === null ? [...list, row] : list.map((x, k) => (k === i ? row : x))));
    this.close();
    await this.save(false, 'Emotional tie saved.');
  }

  protected async remove(index: number): Promise<void> {
    this.ties.update((list) => list.filter((_, k) => k !== index));
    await this.save(false, 'Emotional tie removed.');
  }

  protected async save(next: boolean, message = 'Emotional ties saved.'): Promise<void> {
    this.busy.set(true);
    try {
      await saveSection(this.api, this.view(), 'ties', {
        livingWithResource: this.m.livingWithResource,
        familyCommitted: this.m.familyCommitted,
        tiesNotes: this.m.tiesNotes || null,
        significantTies: this.ties().map((t) => ({ ...t })),
      });
      for (const form of this.forms()) form.control.markAsPristine();
      this.dirty.emit(false);
      this.saved.emit({ message, next });
    } catch (err) {
      this.failed.emit(err);
    } finally {
      this.busy.set(false);
    }
  }
}
