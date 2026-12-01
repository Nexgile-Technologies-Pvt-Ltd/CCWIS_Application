import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlertComponent, IconComponent } from '@ccwis/design/angular';
import { type ApiProblem, toProblem } from '../../../core/api/api';
import { type OrgLevel, OrgUnitsApi } from './org-units.api';

interface Draft {
  key: string;
  label: string;
  isAnchor: boolean;
  ownsCases: boolean;
  /** Saved before: its key cannot change (units use it). */
  saved: boolean;
}

/**
 * Increment 133 (F1): the agency's organisation levels, highest first. The administrator renames,
 * adds, reorders and removes levels, marks the area level (the county by default: the paths of users
 * and cases stop there) and the level cases belong to (the team). A level units still use cannot be
 * removed (the server refuses).
 */
@Component({
  selector: 'ccwis-org-levels',
  imports: [IconComponent, FormsModule, AlertComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="ds-card ds-banded" aria-labelledby="ol-h">
      <header><h2 id="ol-h">Levels</h2></header>
      <form class="ds-card-body" (ngSubmit)="save()">
        <p class="ds-muted">
          Highest first. Each unit sits below a unit of a higher level. The area level names a person's or
          case's area (for example the county or circuit); cases belong to the units at the case level.
        </p>
        @if (problem(); as p) {
          <ds-alert type="error" heading="The levels were not saved" [reference]="p.reference">{{
            p.message
          }}</ds-alert>
        }
        <div class="table-wrap">
          <table class="levels">
            <caption class="sr-only">
              Organisation levels, highest first
            </caption>
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Key</th>
                <th scope="col">Area level</th>
                <th scope="col">Cases belong here</th>
                <th scope="col" class="actions"><span class="sr-only">Order and remove</span></th>
              </tr>
            </thead>
            <tbody>
              @for (d of drafts(); track $index; let i = $index; let last = $last) {
                <tr>
                  <td>
                    <label class="sr-only" [for]="'ol-label-' + i">Name of level {{ i + 1 }}</label>
                    <input
                      [id]="'ol-label-' + i"
                      [name]="'label' + i"
                      [(ngModel)]="d.label"
                      required
                      maxlength="60"
                    />
                  </td>
                  <td>
                    @if (d.saved) {
                      <code>{{ d.key }}</code>
                    } @else {
                      <label class="sr-only" [for]="'ol-key-' + i">Key of level {{ i + 1 }}</label>
                      <input
                        [id]="'ol-key-' + i"
                        [name]="'key' + i"
                        [(ngModel)]="d.key"
                        required
                        maxlength="40"
                        pattern="[a-z][a-z0-9-]*"
                      />
                    }
                  </td>
                  <td>
                    <input
                      type="radio"
                      name="anchor"
                      [id]="'ol-anchor-' + i"
                      [checked]="d.isAnchor"
                      (change)="setAnchor(i)"
                      [attr.aria-label]="'Area level: ' + (d.label || 'level ' + (i + 1))"
                    />
                  </td>
                  <td>
                    <input
                      type="checkbox"
                      [name]="'owns' + i"
                      [(ngModel)]="d.ownsCases"
                      [attr.aria-label]="'Cases belong to ' + (d.label || 'level ' + (i + 1))"
                    />
                  </td>
                  <td class="actions">
                    <button type="button" class="ds-btn small" [disabled]="i === 0" (click)="move(i, -1)">
                      Up<span class="sr-only"> {{ d.label }}</span>
                    </button>
                    <button type="button" class="ds-btn small" [disabled]="last" (click)="move(i, 1)">
                      Down<span class="sr-only"> {{ d.label }}</span>
                    </button>
                    <button type="button" class="ds-btn small danger" (click)="remove(i)">
                      Remove<span class="sr-only"> {{ d.label }}</span>
                    </button>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <div class="buttons">
          <button type="button" class="ds-btn" (click)="add()">
            <ds-icon name="add" [size]="18" /> Add a level
          </button>
          <button type="submit" class="ds-btn primary" [disabled]="busy()">Save levels</button>
        </div>
      </form>
    </section>
  `,
  styles: `
    .ds-card {
      margin-bottom: 1.5rem;
    }
    /* Phase 2: the table scrolls inside the card on a narrow screen instead of being clipped. */
    .table-wrap {
      position: relative;
      max-width: 100%;
      overflow-x: auto;
      margin: var(--space-2) 0 var(--space-4);
    }
    .levels {
      width: 100%;
      border-collapse: collapse;
    }
    .levels th,
    .levels td {
      text-align: left;
      padding: var(--space-2) var(--space-3);
      vertical-align: middle;
      border-bottom: 1px solid var(--line-soft);
    }
    .levels thead th {
      background: var(--bg-alt);
      color: var(--text);
      font-size: var(--text-sm);
      font-weight: 600;
      vertical-align: bottom;
      white-space: nowrap;
      border-bottom-color: var(--line);
    }
    .levels tbody tr:hover > td {
      background: var(--hover);
    }
    .levels input:not([type='radio'], [type='checkbox']) {
      width: 100%;
      min-width: 9rem;
      max-width: 18rem;
    }
    .buttons {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
    }
    /* The order and remove buttons stay a table cell, so the row lines meet; they keep to one line. */
    .levels :is(th, td).actions {
      white-space: nowrap;
      text-align: right;
    }
    .levels td.actions .ds-btn + .ds-btn {
      margin-left: var(--space-2);
    }
  `,
})
export class OrgLevelsComponent {
  private readonly api = inject(OrgUnitsApi);
  readonly levels = input<readonly OrgLevel[]>([]);
  readonly saved = output<OrgLevel[]>();
  protected readonly drafts = signal<Draft[]>([]);
  protected readonly busy = signal(false);
  protected readonly problem = signal<ApiProblem | null>(null);

  constructor() {
    effect(() => this.drafts.set(this.levels().map((l) => ({ ...l, saved: true }))));
  }

  protected setAnchor(i: number): void {
    this.drafts.update((ds) => ds.map((d, j) => ({ ...d, isAnchor: i === j })));
  }

  protected move(i: number, by: -1 | 1): void {
    this.drafts.update((ds) => {
      const next = [...ds];
      const [d] = next.splice(i, 1);
      next.splice(i + by, 0, d!);
      return next;
    });
  }

  protected remove(i: number): void {
    this.drafts.update((ds) => ds.filter((_, j) => j !== i));
  }

  protected add(): void {
    this.drafts.update((ds) => [
      ...ds,
      { key: '', label: '', isAnchor: false, ownsCases: false, saved: false },
    ]);
  }

  protected async save(): Promise<void> {
    this.problem.set(null);
    this.busy.set(true);
    try {
      const levels = await this.api.saveLevels(
        this.drafts().map(({ key, label, isAnchor, ownsCases }) => ({
          key: key.trim(),
          label: label.trim(),
          isAnchor,
          ownsCases,
        })),
      );
      this.saved.emit(levels);
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
