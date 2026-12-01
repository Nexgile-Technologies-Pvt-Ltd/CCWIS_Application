import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  OnInit,
  signal,
  untracked,
} from '@angular/core';
import { CcwisApi, type ProgramAssignment } from '../core/api/ccwis-api';

/**
 * CJAMS "Case notifications" (increment 108): shown when a case opens. Alerts warn the worker (for
 * example danger to the worker recorded at intake); actions ask for work, such as "Identify active
 * persons" when people on the case have no active program assignment. Dismissed for the browser
 * session per case.
 */
@Component({
  selector: 'ccwis-case-notifications',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!dismissed() && (alerts().length || actions().length)) {
      <section class="ds-card notices" aria-labelledby="case-notices-h">
        <header>
          <h2 id="case-notices-h">Case notifications</h2>
          <button type="button" class="ds-btn small" (click)="dismiss()">OK</button>
        </header>
        <div class="ds-card-body cols">
          <div>
            <h3>Alerts ({{ alerts().length }})</h3>
            <ul>
              @for (a of alerts(); track a) {
                <li>{{ a }}</li>
              } @empty {
                <li class="ds-muted">No alerts.</li>
              }
            </ul>
          </div>
          <div>
            <h3>Actions ({{ actions().length }})</h3>
            <ul>
              @for (a of actions(); track a.title) {
                <li>
                  <strong>{{ a.title }}</strong> — {{ a.text }}
                </li>
              } @empty {
                <li class="ds-muted">No actions.</li>
              }
            </ul>
          </div>
        </div>
      </section>
    }
  `,
  styles: `
    .notices header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 1rem;
    }
    .cols {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr));
      gap: 1rem;
    }
    h3 {
      font-size: 1rem;
      margin: 0 0 0.25rem;
    }
    /* Unified pass (process flow): each list is a callout, so what to do next stands out. A list
       with items gets a 4px bar and a tint: actions in the theme's primary (the next step), alerts
       in the warning role; an empty list stays quiet. The words carry the meaning. */
    .cols > div {
      padding: var(--space-3) var(--space-4);
      border: 1px solid var(--line);
      border-left: 4px solid var(--line);
      border-radius: var(--radius-md);
      background: var(--surface);
    }
    .cols > div:nth-child(2):has(li:not(.ds-muted)) {
      border-color: color-mix(in srgb, var(--primary) 35%, var(--line));
      border-left-color: var(--primary);
      background: var(--primary-subtle);
    }
    .cols > div:nth-child(1):has(li:not(.ds-muted)) {
      border-color: color-mix(in srgb, var(--warning) 45%, var(--line));
      border-left-color: var(--warning);
      background: var(--warning-subtle, var(--surface-raised));
    }
    ul {
      margin: var(--space-2) 0 0;
      padding-left: 1.25rem;
    }
    li + li {
      margin-top: var(--space-2);
    }
    li.ds-muted {
      list-style: none;
      margin-left: -1.25rem;
    }
  `,
})
export class CaseNotificationsComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  readonly recordType = input.required<'investigation.case' | 'casework.service-case'>();
  readonly recordId = input.required<string>();
  readonly people = input<readonly { personId: string; name: string }[]>([]);
  /** The page's people with an open program assignment: a change re-reads the assignments. */
  readonly activeIds = input<ReadonlySet<string> | null>(null);
  readonly dangerToWorker = input(false);
  /** Where the worker adds program assignments, for the action text. */
  readonly personsWhere = input('the program assignments section');

  private readonly assignments = signal<ProgramAssignment[] | null>(null);
  protected readonly dismissed = signal(false);

  protected readonly alerts = computed(() =>
    this.dangerToWorker() ? ['Danger to worker was recorded at intake. Plan visits with care.'] : [],
  );
  protected readonly actions = computed(() => {
    const rows = this.assignments();
    if (!rows) return [];
    const active = new Set(rows.filter((r) => r.active).map((r) => r.personId));
    const inactive = this.people().filter((p) => !active.has(p.personId));
    return inactive.length
      ? [
          {
            title: 'Identify active persons',
            text: `Please identify who should be active in the case: ${inactive.map((p) => p.name).join(', ')} ${inactive.length === 1 ? 'has' : 'have'} no active program assignment (see ${this.personsWhere()}).`,
          },
        ]
      : [];
  });

  private get storageKey(): string {
    return `ccwis.case-notices.${this.recordId()}`;
  }

  constructor() {
    // Demo validation video 3 (f0066–f0073): the page reloads its case (a new `people` list) after the
    // worker adds a program assignment; read the assignments again so "Identify active persons" goes
    // away once everyone is active, without a page reload.
    effect(() => {
      this.people();
      this.activeIds();
      const type = this.recordType();
      const id = this.recordId();
      void untracked(async () =>
        this.assignments.set(await this.api.programAssignments(type, id).catch(() => null)),
      );
    });
  }

  ngOnInit(): void {
    try {
      this.dismissed.set(sessionStorage.getItem(this.storageKey) === '1');
    } catch {
      // Storage may be unavailable; the notices simply show again.
    }
  }

  protected dismiss(): void {
    this.dismissed.set(true);
    try {
      sessionStorage.setItem(this.storageKey, '1');
    } catch {
      // Ignored: dismissal lasts for this page only.
    }
  }
}
