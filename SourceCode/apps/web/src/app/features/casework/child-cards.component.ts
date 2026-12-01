import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconComponent, shortDate } from '@ccwis/design/angular';
import type { RemovalChildCard } from '../../core/api/ccwis-api';
import { personName } from '../../shared/labels';
import { personIdOf } from '../../shared/person-id';
import { PersonHistoryDialogComponent } from '../../shared/person-history-dialog.component';

/**
 * Increment 228 (OOH-D-9, OOH-D-21; spec part B, B4 and B6): one card per child on the Child Removal
 * and Placement tabs. Each card has a check box (several children may be ticked), the Person ID and
 * date of birth, the removal date or "Not Removed", the safety assessment recommendation, the
 * placement status, and the Payment History and History links. Data from the case view (226).
 */
@Component({
  selector: 'ccwis-child-cards',
  imports: [RouterLink, IconComponent, PersonHistoryDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <fieldset class="cards-set">
      <legend>{{ legend() }}</legend>
      <ul class="cards" role="list">
        @for (c of cards(); track c.personId) {
          @let who = name(c.child);
          @let off = !selectable()(c);
          <li class="card" [class.on]="isTicked(c.personId)">
            <label class="ds-check pick">
              <input
                type="checkbox"
                [checked]="isTicked(c.personId)"
                [disabled]="off"
                [attr.aria-describedby]="off ? idBase + '-why-' + c.personId : null"
                (change)="toggle(c.personId)"
              />
              <span class="who">{{ who }}</span>
            </label>
            @if (off) {
              <p class="ds-hint" [id]="idBase + '-why-' + c.personId">{{ disabledReason() }}</p>
            }
            <dl class="facts">
              <dt>Person ID</dt>
              <dd>{{ c.child ? personId(c.child) || 'Not recorded' : 'Not recorded' }}</dd>
              <dt>Date of birth</dt>
              <dd>{{ c.child?.birthDate ? date(c.child?.birthDate) : 'Not recorded' }}</dd>
              <dt>Removal date</dt>
              <dd>{{ c.removalDate ? date(c.removalDate) : 'Not Removed' }}</dd>
              <dt>Placement status</dt>
              <dd>
                @if (c.placement; as p) {
                  {{ p.statusLabel }}{{ p.providerName ? ' · ' + p.providerName : '' }}
                } @else {
                  No placement
                }
              </dd>
            </dl>
            @if (c.safetyRecommendation; as s) {
              <p class="safety" [class.unsafe]="s.unsafe">
                <ds-icon [name]="s.unsafe ? 'warning' : 'info'" [size]="18" />
                Safety assessment recommendation: {{ s.label }}
              </p>
            }
            <div class="links">
              <a [routerLink]="['/app/finance/clients', c.personId]"
                >Payment History<span class="sr-only"> of {{ who }}</span></a
              >
              <button
                type="button"
                class="ds-link-btn"
                (click)="history.open(historyKind(), $any($event.currentTarget))"
              >
                History<span class="sr-only"> of {{ who }}</span>
              </button>
            </div>
            <ccwis-person-history-dialog #history [personId]="c.personId" [name]="who" />
          </li>
        } @empty {
          <li class="ds-muted">No child on this case.</li>
        }
      </ul>
    </fieldset>
  `,
  styles: `
    .cards-set {
      border: 0;
      padding: 0;
      margin: 0 0 0.75rem;
      min-width: 0;
    }
    .cards-set legend {
      font-weight: 700;
      padding: 0;
      margin-bottom: 0.4rem;
    }
    .cards {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 16rem), 1fr));
      gap: 0.75rem;
    }
    .card {
      border: 1px solid var(--border);
      border-radius: var(--radius, 8px);
      padding: 0.6rem 0.75rem;
      background: var(--bg);
      min-width: 0;
    }
    .card.on {
      border-color: var(--primary);
      box-shadow: inset 0.25rem 0 0 var(--primary);
    }
    .pick {
      font-weight: 700;
      min-height: 2.75rem;
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    .pick input {
      width: 1.25rem;
      height: 1.25rem;
    }
    .facts {
      display: grid;
      grid-template-columns: auto 1fr;
      gap: 0.15rem 0.6rem;
      margin: 0.3rem 0;
      font-size: 0.9rem;
    }
    .facts dt {
      color: var(--muted);
    }
    .facts dd {
      margin: 0;
      overflow-wrap: anywhere;
    }
    /* The icon sits beside the first line when the recommendation wraps (global alignment pass). */
    .safety {
      display: flex;
      align-items: flex-start;
      gap: var(--space-2);
      margin: var(--space-1) 0;
      font-size: var(--text-sm);
      line-height: 1.35;
    }
    .safety ds-icon {
      flex: none;
      margin-top: 0.05em;
    }
    .safety.unsafe {
      font-weight: 700;
      color: var(--error);
    }
    .links {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem 1rem;
      align-items: center;
    }
    .links a,
    .links button {
      min-height: 2.75rem;
      display: inline-flex;
      align-items: center;
    }
    .ds-link-btn {
      font: inherit;
      background: none;
      border: 0;
      padding: 0;
      color: var(--link);
      text-decoration: underline;
      cursor: pointer;
    }
  `,
})
export class ChildCardsComponent {
  private static next = 0;
  readonly cards = input.required<readonly RemovalChildCard[]>();
  /** The ticked children (two-way). */
  readonly selected = model<readonly string[]>([]);
  readonly legend = input('Children');
  /** Whether a card may be ticked (all by default). */
  readonly selectable = input<(c: RemovalChildCard) => boolean>(() => true);
  /** Why a card cannot be ticked, read with its check box. */
  readonly disabledReason = input('');
  /** Which history the History link opens: removals on the removal tab, placements on the placement tab. */
  readonly historyKind = input<'removals' | 'placements'>('placements');

  protected readonly idBase = `cc-${ChildCardsComponent.next++}`;
  protected readonly name = personName;
  protected readonly personId = personIdOf;
  protected readonly date = shortDate;

  protected isTicked(id: string): boolean {
    return this.selected().includes(id);
  }

  protected toggle(id: string): void {
    const now = this.selected();
    this.selected.set(now.includes(id) ? now.filter((x) => x !== id) : [...now, id]);
  }
}
