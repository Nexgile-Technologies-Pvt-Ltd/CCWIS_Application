import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { type DonutSlice, DonutComponent } from './donut.component';
import { SectionCardComponent } from './section-card.component';

/**
 * Increment 251 (look kit; "Workload summary" and "Intake queue" of increment 224): a rail card
 * holding the `ds-donut` of increment 224, so every module's summary donut has the same card. The
 * legend list is the text alternative and is named "<label>: <total> <unit>". A header action
 * (`[actions]`, e.g. "View details") shows only when a page exists to open.
 */
@Component({
  selector: 'ds-donut-card',
  imports: [DonutComponent, SectionCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ds-section-card [heading]="heading()" [level]="level()" dense>
      <ng-container ngProjectAs="[actions]"><ng-content select="[actions]" /></ng-container>
      <ds-donut [label]="label() || heading()" [unit]="unit()" [slices]="slices()" />
    </ds-section-card>
  `,
  styles: `
    :host {
      display: block;
    }
  `,
})
export class DonutCardComponent {
  readonly heading = input.required<string>();
  readonly level = input<2 | 3>(2);
  /** The legend's name (the heading by default), e.g. "Reports by status". */
  readonly label = input<string>('');
  /** The word after the total, e.g. "Total tasks". */
  readonly unit = input<string>('Total');
  readonly slices = input.required<readonly DonutSlice[]>();
}
