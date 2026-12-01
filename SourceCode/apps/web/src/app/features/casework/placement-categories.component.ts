import { ChangeDetectionStrategy, Component, inject, type OnInit, signal } from '@angular/core';
import { IconComponent } from '@ccwis/design/angular';
import { CodeLabels } from '../../shared/labels';

export const PLACEMENT_CATEGORY_TABLE = 'placement-category-info';

/**
 * Increment 243 (spec part A OOH-27; spec part B, B6): the information panel above the provider
 * search. The lines are the agency's code table `placement-category-info` (the placement categories,
 * then "least restrictive and close to the home community"), in its order; a tenant without the
 * table shows no panel rather than wording the agency has not set.
 */
@Component({
  selector: 'ccwis-placement-categories',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (lines().length) {
      <aside class="categories" aria-labelledby="pc-h">
        <h4 class="h4" id="pc-h"><ds-icon name="info" [size]="18" /> Placement categories</h4>
        <ul>
          @for (l of lines(); track l) {
            <li>{{ l }}</li>
          }
        </ul>
      </aside>
    }
  `,
  styles: `
    .categories {
      border: 1px solid var(--border);
      border-left: 4px solid var(--info, var(--border));
      border-radius: var(--radius);
      background: var(--surface, var(--bg));
      padding: 0.5rem 1rem;
      margin: 0.5rem 0 0.75rem;
    }
    .h4 {
      display: flex;
      align-items: center;
      gap: 0.4rem;
      font-size: 0.95rem;
      margin: 0.25rem 0;
    }
    ul {
      margin: 0.25rem 0;
      padding-left: 1.25rem;
    }
  `,
})
export class PlacementCategoriesComponent implements OnInit {
  private readonly codes = inject(CodeLabels);
  protected readonly lines = signal<readonly string[]>([]);

  async ngOnInit(): Promise<void> {
    await this.codes.load(PLACEMENT_CATEGORY_TABLE).catch(() => undefined);
    this.lines.set(this.codes.options(PLACEMENT_CATEGORY_TABLE).map((o) => o.label));
  }
}
