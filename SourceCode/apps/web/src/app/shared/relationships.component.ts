import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlertComponent, AvatarComponent, BadgeComponent } from '@ccwis/design/angular';
import { toProblem } from '../core/api/api';
import { CodeLabels } from './labels';

/** A person the tab lists. */
export interface RelationshipPerson {
  readonly personId: string;
  readonly name: string;
  readonly age: string;
  readonly number: string;
}
/** A recorded relationship, labelled both ways. */
export interface RelationshipRow {
  readonly personAId: string;
  readonly personBId: string;
  readonly type: string;
  readonly aToB: string;
  readonly bToA: string;
  readonly isCaregiver: boolean;
}
/** What saving sends: "A is <type> of B". */
export interface RelationshipSave {
  personAId: string;
  personBId: string;
  type: string;
  isCaregiver: boolean;
}

/**
 * CJAMS Relationship tab (increment 114 on the intake; shared with the service case in 125). Pick a person; every other person on the report
 * shows what they are to that person ("Biological mother", "Caregiver"), or "Unknown". Edit sets
 * "<other> is the <type> of <selected>" with "Is caregiver?"; the reverse shows when the other
 * person is picked ("Biological daughter"). Relationships belong to the people, so ones recorded
 * on earlier reports or cases appear too.
 */
@Component({
  selector: 'ccwis-relationships',
  imports: [FormsModule, AlertComponent, AvatarComponent, BadgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p class="ds-muted">
      Choose a person. Each other person shows what they are to the chosen person; use Edit to record or
      change it.
    </p>
    @if (persons().length < 2) {
      <p class="ds-muted">{{ fewPeopleHint() }}</p>
    } @else {
      <fieldset class="pick">
        <legend>Show relationships with</legend>
        @for (p of persons(); track p.personId) {
          <label class="ds-check">
            <input
              type="radio"
              name="rel-selected"
              [value]="p.personId"
              [ngModel]="selected()"
              (ngModelChange)="choose($event)"
            />
            {{ p.name }}
          </label>
        }
      </fieldset>
      <p class="banner" aria-live="polite">
        Showing relationships with <strong>{{ selectedName() }}</strong>
      </p>
      @if (problem()) {
        <ds-alert type="error" heading="The relationship was not saved">{{ problem() }}</ds-alert>
      }
      <div aria-live="polite">
        @if (warning()) {
          <ds-alert type="warning" heading="Relationship saved">{{ warning() }}</ds-alert>
        }
      </div>
      <ul class="cards">
        @for (o of others(); track o.personId) {
          <li class="card">
            <div class="who">
              <ds-avatar [name]="o.name" />
              <span>
                <strong>{{ o.name }}</strong>
                <span class="ds-muted small">{{ o.age }}{{ o.number ? ' · ' + o.number : '' }}</span>
              </span>
            </div>
            <div class="chips">
              <ds-badge [tone]="o.label ? 'info' : 'neutral'">{{ o.label || 'Unknown' }}</ds-badge>
              @if (o.caregiver) {
                <ds-badge tone="warning">Caregiver of {{ selectedName() }}</ds-badge>
              }
              @if (o.caredFor) {
                <ds-badge tone="warning">Cared for by {{ selectedName() }}</ds-badge>
              }
            </div>
            <!-- CPS-036: the relationship read both ways, in the chart's words, so the direction is plain. -->
            @if (o.label) {
              <p class="reads small">
                <strong>{{ o.name }}</strong> is the {{ inSentence(o.label) }} of
                <strong>{{ selectedName() }}</strong
                >.
                @if (o.reverse) {
                  <br /><strong>{{ selectedName() }}</strong> is the {{ inSentence(o.reverse) }} of
                  <strong>{{ o.name }}</strong
                  >.
                }
              </p>
            } @else {
              <p class="reads small ds-muted">No relationship recorded with {{ selectedName() }} yet.</p>
            }
            @if (editing() === o.personId) {
              <form class="edit" (ngSubmit)="record(o.personId)">
                <label [for]="'rel-type-' + o.personId"
                  >{{ o.name }} is the … of {{ selectedName() }} <span class="ds-req">(required)</span></label
                >
                <select [id]="'rel-type-' + o.personId" name="type" [(ngModel)]="draft.type" required>
                  <option value="">Choose a relationship…</option>
                  @for (t of codes.options('relationship-type'); track t.key) {
                    <option [value]="t.key">{{ t.label }}</option>
                  }
                </select>
                <label class="ds-check"
                  ><input type="checkbox" name="caregiver" [(ngModel)]="draft.isCaregiver" /> Is caregiver of
                  {{ selectedName() }}</label
                >
                <div class="actions">
                  <button type="submit" class="ds-btn small primary" [disabled]="busy() || !draft.type">
                    Save
                  </button>
                  <button type="button" class="ds-btn small" (click)="editing.set(null)">Cancel</button>
                </div>
              </form>
            } @else if (editable()) {
              <button type="button" class="ds-btn small" (click)="edit(o.personId, o.type, o.caregiver)">
                Edit<span class="sr-only"> what {{ o.name }} is to {{ selectedName() }}</span>
              </button>
            }
          </li>
        }
      </ul>
    }
  `,
  styles: `
    .pick {
      border: 0;
      padding: 0;
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem 1.25rem;
    }
    .pick legend {
      font-weight: 700;
      margin-bottom: 0.25rem;
    }
    .banner {
      background: color-mix(in srgb, var(--warning) 18%, var(--bg));
      border-left: 4px solid var(--warning);
      padding: 0.5rem 0.75rem;
    }
    .cards {
      list-style: none;
      padding: 0;
      margin: 0;
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 16rem), 1fr));
      gap: 0.75rem;
    }
    .card {
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 0.75rem;
      display: grid;
      gap: 0.5rem;
    }
    .who {
      display: flex;
      gap: 0.5rem;
      align-items: center;
    }
    .who span {
      display: grid;
    }
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 0.35rem;
      /* A long name in "Caregiver of …" wraps inside a narrow card (phone width). */
      overflow-wrap: anywhere;
    }
    .reads {
      margin: 0;
      line-height: 1.45;
    }
    .edit {
      display: grid;
      gap: 0.4rem;
    }
    .actions {
      display: flex;
      gap: 0.5rem;
    }
    .small {
      font-size: var(--text-sm, 0.85rem);
    }
  `,
})
export class RelationshipsComponent {
  protected readonly codes = inject(CodeLabels);
  /** CPS-036: a role read inside the sentence ("the mother of"); an acronym (e.g. CASA) stays as is. */
  protected inSentence(label: string): string {
    return label
      .split(' ')
      .map((w) => (w.length > 1 && w === w.toUpperCase() ? w : w.charAt(0).toLowerCase() + w.slice(1)))
      .join(' ');
  }
  readonly people = input.required<readonly RelationshipPerson[]>();
  readonly relationships = input<readonly RelationshipRow[]>([]);
  /** Who is chosen first (for example the first alleged victim or child). */
  readonly preferred = input<string | null>(null);
  readonly editable = input(false);
  readonly save = input.required<(body: RelationshipSave) => Promise<unknown>>();
  readonly fewPeopleHint = input('Add at least two people first.');
  readonly changed = output<string>();

  private readonly chosen = signal<string | null>(null);
  protected readonly editing = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly problem = signal('');
  /** Increment 149 (CJAMS toast, video 1 f0030): the caregiver has no marital status recorded. */
  protected readonly warning = signal('');
  protected draft = { type: '', isCaregiver: false };

  /**
   * CW-ASMT-003: each person once (a person listed twice, e.g. with two roles, showed one card twice;
   * the cards are tracked by person).
   */
  protected readonly persons = computed(() =>
    this.people().filter((p, i, all) => all.findIndex((x) => x.personId === p.personId) === i),
  );
  /** The chosen person, or the preferred one, or the first person. */
  protected readonly selected = computed(() => {
    const ids = this.persons().map((p) => p.personId);
    const c = this.chosen();
    if (c && ids.includes(c)) return c;
    const p = this.preferred();
    return p && ids.includes(p) ? p : (ids[0] ?? '');
  });
  protected readonly selectedName = computed(
    () => this.persons().find((p) => p.personId === this.selected())?.name ?? '',
  );
  /** Each other person and what they are to the selected person. */
  protected readonly others = computed(() => {
    const s = this.selected();
    const rels = this.relationships();
    return this.persons()
      .filter((p) => p.personId !== s)
      .map((p) => {
        const asA = rels.find((r) => r.personAId === p.personId && r.personBId === s);
        const asB = rels.find((r) => r.personAId === s && r.personBId === p.personId);
        return {
          ...p,
          label: asA?.aToB ?? asB?.bToA ?? '',
          /** CPS-036: what the selected person is to this one (the same pair read the other way). */
          reverse: asA?.bToA ?? asB?.aToB ?? '',
          // The stored type reads "A is <type> of B"; editing always records "other is <type> of selected".
          type: asA?.type ?? '',
          caregiver: asA?.isCaregiver ?? false,
          /** CPS-036: the selected person cares for this one (recorded from the other side). */
          caredFor: asB?.isCaregiver ?? false,
        };
      });
  });

  constructor() {
    void this.codes.load('relationship-type');
  }

  protected choose(personId: string): void {
    this.chosen.set(personId);
    this.editing.set(null);
  }

  protected edit(personId: string, type: string, caregiver: boolean): void {
    this.draft = { type, isCaregiver: caregiver };
    this.problem.set('');
    this.editing.set(personId);
  }

  protected async record(personId: string): Promise<void> {
    this.busy.set(true);
    this.problem.set('');
    this.warning.set('');
    try {
      const saved = (await this.save()({
        personAId: personId,
        personBId: this.selected(),
        type: this.draft.type,
        isCaregiver: this.draft.isCaregiver,
      })) as { warnings?: string[] } | null | undefined;
      this.warning.set(saved?.warnings?.join(' ') ?? '');
      this.editing.set(null);
      this.changed.emit('Relationship saved.');
    } catch (err) {
      const p = toProblem(err);
      this.problem.set([p.message, ...p.details.map((x) => x.message)].join(' '));
    } finally {
      this.busy.set(false);
    }
  }
}
