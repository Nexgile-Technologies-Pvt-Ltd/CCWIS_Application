import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { SectionCardComponent, type StripItem } from '@ccwis/design/angular';
import type { CaseRow, ServiceCaseRow } from '../../core/api/ccwis-api';
import { SessionService } from '../../core/session/session.service';
import { FigureStripComponent } from './figure-strip.component';
import { caseloadFigures } from './home-figures';

/**
 * Increment 197: "Caseload at a glance" on a caseworker's or service worker's workspace rail: open
 * CPS cases by response, open service cases, next steps past due and cases not yet accepted. From
 * the cases the workspace already loads; the CPS figures only for readers of CPS cases.
 */
@Component({
  selector: 'ccwis-caseload-glance',
  imports: [FigureStripComponent, SectionCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // Unified pass: the figures as one horizontal strip (board "My caseload"); same items.
  template: `
    <ds-section-card heading="Caseload at a glance" dense>
      <ccwis-figure-strip label="Caseload figures" [items]="items()" />
    </ds-section-card>
  `,
  styles: `
    :host {
      display: block;
    }
  `,
})
export class CaseloadGlanceComponent {
  private readonly session = inject(SessionService);
  /** Every CPS case of the worker, closed ones too. */
  readonly cases = input<readonly CaseRow[]>([]);
  /** Every service case of the worker, closed ones too. */
  readonly serviceCases = input<readonly ServiceCaseRow[]>([]);
  /** Increment 199: false when the service cases could not be loaded (no figure, rather than 0). */
  readonly serviceLoaded = input(true);
  /** Fixed at creation, so tests and screenshots are stable within a view. */
  private readonly now = Date.now();

  protected readonly items = computed<StripItem[]>(() => {
    const f = caseloadFigures(this.cases(), this.serviceCases(), this.now);
    const cps = this.session.can('investigation.case.read', 'read');
    const svc = this.session.can('casework.case.read', 'read') && this.serviceLoaded();
    return [
      ...(cps
        ? [
            { key: 'ir', label: 'Open IR', value: f.ir, tone: 'info', icon: 'folder_open' } as const,
            { key: 'ar', label: 'Open AR', value: f.ar, tone: 'info', icon: 'folder_open' } as const,
          ]
        : []),
      ...(svc
        ? [
            {
              key: 'svc',
              label: 'Open service',
              value: f.service,
              tone: 'info',
              icon: 'folder_open',
            } as const,
          ]
        : []),
      // Increment 199: only over lists this user may read and that loaded.
      ...(cps || svc
        ? [
            {
              key: 'od',
              label: 'Next step past due',
              value: f.nextStepOverdue,
              tone: f.nextStepOverdue ? 'error' : 'success',
              icon: f.nextStepOverdue ? 'error' : 'check_circle',
            } as const,
          ]
        : []),
      ...(cps
        ? [
            {
              key: 'na',
              label: 'To accept',
              value: f.notAccepted,
              tone: f.notAccepted ? 'warning' : 'neutral',
              icon: 'hourglass_empty',
            } as const,
          ]
        : []),
    ];
  });
}
