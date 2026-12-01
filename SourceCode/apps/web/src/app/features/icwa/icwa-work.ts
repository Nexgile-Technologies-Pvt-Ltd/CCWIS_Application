import { Directive, inject, input, type OnInit, output, signal } from '@angular/core';
import { shortDate, type Tone } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { agencyToday } from '../../core/session/session.service';
import { CodeLabels } from '../../shared/labels';

/** The ICWA tables increment 179 adds (MIFPA court records). */
export const MIFPA_COURT_TABLES = [
  'active-effort-element',
  'active-efforts-adequacy',
  'active-efforts-determined-by',
  'icwa-preference-temporary',
  'icwa-preference-permanency',
  'preference-good-cause',
  'tribal-placement-input',
  'qew-qualification',
  'qew-proceeding',
  'emergency-end-reason',
  'consent-by',
  'consent-type',
  'consent-language',
];

export const TIMELINE_TONE: Record<string, Tone> = {
  met: 'success',
  pending: 'info',
  due: 'warning',
  overdue: 'error',
};

/**
 * Increment 179: what every MIFPA court record section of a child shares: the child, the case, the
 * worker's right to record, loading, one problem shown at the top and a message when work is done.
 */
@Directive()
export abstract class IcwaWork implements OnInit {
  protected readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly childId = input.required<string>();
  readonly caseId = input.required<string>();
  readonly canWork = input(false);
  readonly changed = output<string>();
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly date = shortDate;
  protected readonly today = agencyToday();

  async ngOnInit(): Promise<void> {
    try {
      await this.load();
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected abstract load(): Promise<void>;

  protected async run(work: () => Promise<string>): Promise<void> {
    this.problem.set(null);
    this.busy.set(true);
    try {
      const message = await work();
      await this.load();
      this.changed.emit(message);
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
