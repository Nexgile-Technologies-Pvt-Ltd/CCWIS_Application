import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { AlertComponent, StatusChipComponent } from '@ccwis/design/angular';
import type { ComplianceView } from './icwa-court-types';
import { IcwaWork, TIMELINE_TONE } from './icwa-work';

const STATUS: Record<string, string> = {
  applies: 'ICWA applies',
  'does-not-apply': 'ICWA does not apply',
  'reason-to-know': 'Reason to know: treated as an Indian child',
  unknown: 'Not yet known',
};
const ITEM: Record<string, string> = { met: 'Done', pending: 'Pending', due: 'Due', overdue: 'Overdue' };

/**
 * The child's ICWA / MIFPA compliance summary (increment 179; M2 `mn-icwa-compliance-summary`):
 * status, what is overdue, due or pending with its rule, and the current active efforts period.
 */
@Component({
  selector: 'ccwis-icwa-compliance',
  imports: [AlertComponent, StatusChipComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="transfer" [attr.aria-labelledby]="'cs-h-' + childId()">
      <h4 class="h4" [id]="'cs-h-' + childId()">ICWA and MIFPA compliance summary</h4>
      @if (problem(); as p) {
        <ds-alert type="error" heading="The summary did not load" [reference]="p.reference">
          <p>{{ p.message }}</p>
        </ds-alert>
      }
      @if (view(); as v) {
        <p>
          <strong>{{ status(v.icwaStatus) }}</strong>
          @if (v.overdue) {
            · <ds-status-chip [label]="v.overdue + ' overdue'" tone="error" />
          }
        </p>
        <ul class="list">
          @for (i of v.timeline; track i.key) {
            <li>
              {{ i.label }}{{ i.dueOn ? ' · ' + date(i.dueOn) : '' }}
              <ds-status-chip [label]="item(i.status)" [tone]="tone(i.status)" />
              <span class="ds-muted"> {{ i.ruleRef }}</span>
            </li>
          } @empty {
            <li class="ds-muted">Nothing due.</li>
          }
        </ul>
        <p class="ds-muted">
          Active efforts:
          @if (v.activeEfforts; as a) {
            {{ date(a.periodFrom) }} to {{ date(a.periodTo) }}, {{ a.efforts }} recorded,
            {{ a.missingElements.length }} of 10 elements without an effort
          } @else {
            no reporting period
          }
          · Placement deviations: {{ v.placement.deviations }} · Expert witnesses: {{ v.court.witnesses }} ({{
            v.court.testimony
          }}
          testified) · Consents: {{ v.consents.executed }} in force, {{ v.consents.withdrawn }} withdrawn
        </p>
      }
    </section>
  `,
  styleUrl: './icwa.css',
})
export class IcwaComplianceComponent extends IcwaWork {
  protected readonly view = signal<ComplianceView | null>(null);
  protected readonly status = (s: string) => STATUS[s] ?? s;
  protected readonly item = (s: string) => ITEM[s] ?? s;
  protected readonly tone = (s: string) => TIMELINE_TONE[s] ?? 'neutral';

  protected async load(): Promise<void> {
    this.view.set(await this.api.icwaGet<ComplianceView>(`children/${this.childId()}/compliance`));
  }
}
