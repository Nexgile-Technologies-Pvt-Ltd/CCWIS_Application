import {
  ChangeDetectionStrategy,
  Component,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { Provider, RateCategory, RemovalView } from '../../core/api/ccwis-api';
import { PlacementCategoriesComponent } from './placement-categories.component';
import { PlacementFormComponent } from './placement-form.component';
import { PlacementMatchComponent } from './placement-match.component';
import { ProviderSearchComponent } from './provider-search.component';

/**
 * Increment 243 (spec part A OOH-27 to 30; spec part B, B6): the steps of a new placement. First the
 * categories panel and Search Provider (with the needs match below it); Next, or Choose in the
 * match, opens the Add Provider form; BACK TO SEARCH RESULTS returns to the results as they were.
 * The search stays on the page while the form is open, so its results are kept.
 */
@Component({
  selector: 'ccwis-placement-new',
  imports: [
    PlacementCategoriesComponent,
    ProviderSearchComponent,
    PlacementMatchComponent,
    PlacementFormComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="search-anchor" id="rm-search" tabindex="-1" [hidden]="step() !== 'search'">
      <ccwis-placement-categories />
      <ccwis-provider-search [removalId]="first().id" [canWork]="canWork()" (chosen)="pick($event)" />
      <ccwis-placement-match
        [removalId]="first().id"
        [removalVersion]="first().version"
        [canWork]="canWork()"
        (chosen)="pick($event)"
        (changed)="changed.emit($event)"
      />
    </div>
    <div id="rm-add-provider" tabindex="-1" [hidden]="step() !== 'form'">
      <ccwis-placement-form
        [removal]="first()"
        [alsoFor]="rest()"
        [providers]="providers()"
        [rateCategories]="rateCategories()"
        (changed)="changed.emit($event)"
        (placed)="placed.emit($event)"
        (back)="back()"
      />
    </div>
  `,
  styleUrl: './removals-section.component.css',
})
export class PlacementNewComponent {
  readonly first = input.required<RemovalView>();
  readonly rest = input<readonly RemovalView[]>([]);
  readonly providers = input<Provider[]>([]);
  readonly rateCategories = input<Readonly<Record<string, RateCategory>>>({});
  readonly canWork = input(false);
  readonly changed = output<string>();
  readonly placed = output<string>();

  protected readonly step = signal<'search' | 'form'>('search');
  private readonly form = viewChild.required(PlacementFormComponent);

  protected pick(choice: { providerId: string; exception: boolean }): void {
    this.form().choose(choice);
    this.step.set('form');
    this.focusLater('rm-add-provider');
  }

  protected back(): void {
    this.step.set('search');
    this.focusLater('ps-res-h');
  }

  private focusLater(id: string): void {
    setTimeout(() => (document.getElementById(id) ?? document.getElementById('rm-search'))?.focus());
  }
}
