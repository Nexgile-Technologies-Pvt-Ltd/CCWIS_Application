import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { IconComponent, KpiStripComponent, SectionCardComponent } from '@ccwis/design/angular';
import { agreementGlances, paymentFigures } from './subsidy-payments-glance';
import { SubsidyPaymentsGlance } from './subsidy-payments-glance.service';

/**
 * Increment 273: the subsidy payments rail of the case page (in the record layout's rail slot, above
 * the case's own widgets). Shown only while the Payments section is open and has data: the paid
 * total and, per agreement, the last payment, next payment month, current rate and suspension.
 */
@Component({
  selector: 'ccwis-subsidy-payments-rail',
  imports: [IconComponent, KpiStripComponent, SectionCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (glance.view(); as v) {
      @if (v.payments.length) {
        <ds-kpi-strip label="Subsidy payment figures" [items]="figures()" stacked />
      }
      @for (g of glances(); track g.id) {
        <ds-section-card [heading]="g.heading" dense>
          <ul class="facts">
            @for (f of g.facts; track f.key) {
              <li [class]="'tone-' + f.tone">
                <ds-icon [name]="f.icon" [size]="18" />
                <span>
                  <span class="label">{{ f.label }}</span>
                  <strong>{{ f.value }}</strong>
                  @if (f.detail) {
                    <span class="ds-muted detail">{{ f.detail }}</span>
                  }
                </span>
              </li>
            }
          </ul>
        </ds-section-card>
      }
    }
  `,
  styles: `
    :host {
      display: block;
    }
    :host > * + * {
      margin-top: var(--density-gap);
    }
    .facts {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .facts li {
      display: flex;
      gap: var(--space-2);
      align-items: flex-start;
      padding: var(--space-2) 0;
      border-bottom: 1px solid var(--line-soft);
    }
    .facts li:last-child {
      border-bottom: 0;
    }
    .facts li > span {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .label {
      font-size: var(--text-sm);
      color: var(--muted);
    }
    .detail {
      font-size: var(--text-sm);
    }
    .tone-warning ds-icon {
      color: var(--warning-ink, var(--warning));
    }
    .tone-success ds-icon {
      color: var(--success);
    }
    .tone-info ds-icon,
    .tone-neutral ds-icon {
      color: var(--primary-dark, var(--primary));
    }
  `,
})
export class SubsidyPaymentsRailComponent {
  protected readonly glance = inject(SubsidyPaymentsGlance);
  protected readonly glances = computed(() => {
    const v = this.glance.view();
    return v ? agreementGlances(v) : [];
  });
  protected readonly figures = computed(() => {
    const v = this.glance.view();
    return v ? paymentFigures(v) : [];
  });
}
