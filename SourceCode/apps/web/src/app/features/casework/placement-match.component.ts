import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  type OnInit,
  output,
  signal,
} from '@angular/core';
import type { FormDefinition, FormResponse } from '@ccwis/engine-forms';
import {
  AlertComponent,
  FormRendererComponent,
  DataGridComponent,
  type GridColumn,
} from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels, formCodeTables } from '../../shared/labels';

interface Match {
  providerId: string;
  name: string;
  type: string;
  licenceStatus: string;
  county: string | null;
  capacity: number;
  occupied: number;
  available: number;
  kin: boolean;
  eligible: boolean;
  selectable: boolean;
  conditions: { condition: string; blocks: boolean; exceptionAllowed: boolean; message: string }[];
}

/**
 * Placement matching for a child in care (MN RFP `mn-wf-placement-match`; increment 23): the needs
 * profile and providers ranked relatives first with their free places; choosing one fills the
 * placement form, and an ineligible choice asks for an exception reason.
 */
@Component({
  selector: 'ccwis-placement-match',
  imports: [AlertComponent, FormRendererComponent, DataGridComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <details class="match">
      <summary>Find a placement by the child’s needs</summary>
      @if (problem(); as p) {
        <ds-alert type="error" heading="That did not work" [reference]="p.reference">
          <p>{{ p.message }}</p>
          @for (d of p.details; track $index) {
            <p>{{ d.message }}</p>
          }
        </ds-alert>
      }
      @if (form(); as f) {
        <ds-form-renderer
          [definition]="f"
          [options]="options(f)"
          [initial]="needs()"
          submitLabel="Save the needs"
          (submitted)="saveNeeds($event)"
        />
      }
      <ds-data-grid
        caption="Providers, relatives first, then by free places"
        [columns]="matchColumns()"
        [rows]="matches()"
        emptyMessage="No provider matches the needs."
      />
    </details>
  `,
  styles: `
    .match {
      margin: 0.75rem 0;
    }
    .match summary {
      cursor: pointer;
      font-weight: 700;
    }
  `,
  styleUrl: './removals-section.component.css',
})
export class PlacementMatchComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly removalId = input.required<string>();
  /**
   * Increment 142 (F4 phase 2): the removal's version, from the parent, which reloads after every
   * edit on the page; the needs save sends it as If-Match.
   */
  readonly removalVersion = input.required<number>();
  readonly canWork = input(false);
  readonly chosen = output<{ providerId: string; exception: boolean }>();
  readonly changed = output<string>();

  protected readonly matches = signal<Match[]>([]);
  protected readonly needs = signal<FormResponse | null>(null);
  protected readonly form = signal<FormDefinition | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);

  async ngOnInit(): Promise<void> {
    try {
      const f = (await this.api.form('casework.placement-needs')).definition;
      await this.codes.load('provider-type', ...formCodeTables(f));
      this.form.set(f);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
    await this.load();
  }

  private async load(): Promise<void> {
    try {
      const body = await this.api.caseworkGet<{ needs: FormResponse | null; matches: Match[] }>(
        `removals/${this.removalId()}/placement-matches`,
      );
      this.needs.set(body.needs);
      this.matches.set(body.matches);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected options(form: FormDefinition): Record<string, { key: string; label: string }[]> {
    return Object.fromEntries(formCodeTables(form).map((t) => [t, this.codes.options(t)]));
  }

  /** Increment 82: the matches on the shared grid, with Choose as the row action. */
  protected readonly matchColumns = computed<GridColumn<Match>[]>(() => [
    { key: 'name', label: 'Provider', value: (m) => m.name },
    { key: 'type', label: 'Type', value: (m) => this.codes.label('provider-type', m.type) },
    {
      key: 'free',
      label: 'Free places',
      value: (m) => `${m.available} of ${m.capacity}`,
      sortValue: (m) => m.available,
    },
    {
      key: 'notes',
      label: 'Notes',
      value: (m) => m.conditions.map((c) => c.message).join('; ') || (m.kin ? 'Relative' : 'Eligible'),
    },
    {
      key: 'choose',
      label: 'Choose',
      value: () => '',
      action: {
        label: () => 'Choose',
        ariaLabel: (m) => `Choose ${m.name}`,
        run: (m) => this.choose(m),
        disabled: (m) => !m.selectable || !this.canWork(),
      },
    },
  ]);
  protected choose(m: Match): void {
    this.chosen.emit({ providerId: m.providerId, exception: !m.eligible });
  }

  protected async saveNeeds(answers: FormResponse): Promise<void> {
    this.problem.set(null);
    try {
      await this.api.caseworkPut(`removals/${this.removalId()}/needs`, { answers }, this.removalVersion());
      await this.load();
      this.changed.emit('Placement needs saved.');
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }
}
