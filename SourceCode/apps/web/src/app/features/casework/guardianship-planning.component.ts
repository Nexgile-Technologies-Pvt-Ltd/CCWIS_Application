import { NgComponentOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  AlertComponent,
  BreadcrumbComponent,
  EmptyStateComponent,
  IconComponent,
  RecordHeaderComponent,
  RecordLayoutComponent,
  shortDate,
  StatusChipComponent,
} from '@ccwis/design/angular';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CcwisApi, type ServiceCaseView } from '../../core/api/ccwis-api';
import type { GapStepsView, GuardianshipView } from '../../core/api/guardianship-types';
import { CodeLabels, personName, statusOf } from '../../shared/labels';
import { personIdOf } from '../../shared/person-id';
import { GAP_STEP_COMPONENTS } from './gap-step-forms.component';
import { GapStepperComponent } from './gap-stepper.component';
import { GuardianshipRailComponent } from './guardianship-rail.component';
import { type GapStepContext, gapStepRoute, isGapStep } from './guardianship-steps';

const STATUS: Record<string, string> = {
  planning: 'Planning the guardianship',
  finalised: 'Guardianship granted',
  withdrawn: 'Withdrawn',
};

/**
 * Increment 268 (GAP1-18, GAP1-26, GAP1-27, GAP2-7, GAP2-13, GAP3-14): the guardianship planning
 * page, `/app/casework/cases/:id/guardianship/:gid/:step`. A header with the child and the
 * guardians, the seven-step stepper, the chosen step (the step's own component from
 * `GAP_STEP_COMPONENTS`, given one `context`), and the planning rail. A locked step says which step
 * to complete first and shows its form read-only; the server refuses its save too.
 *
 * `/app/casework/cases/:id/guardianship?child=<person>` (the permanency plan's Proceed) opens the
 * child's guardianship on its Application step, or offers to start planning when there is none.
 */
@Component({
  selector: 'ccwis-guardianship-planning',
  imports: [
    NgComponentOutlet,
    RouterLink,
    AlertComponent,
    BreadcrumbComponent,
    EmptyStateComponent,
    IconComponent,
    RecordHeaderComponent,
    RecordLayoutComponent,
    StatusChipComponent,
    GapStepperComponent,
    GuardianshipRailComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './guardianship-planning.component.html',
  styleUrl: './guardianship-planning.component.css',
})
export class GuardianshipPlanningComponent {
  private readonly api = inject(CcwisApi);
  private readonly router = inject(Router);
  protected readonly codes = inject(CodeLabels);
  /** The service case. */
  readonly id = input.required<string>();
  /** The guardianship, when the route names one. */
  readonly gid = input<string | undefined>(undefined);
  readonly step = input<string | undefined>(undefined);
  /** `?child=`: the child the permanency plan's Proceed is for. */
  readonly child = input<string | undefined>(undefined);

  protected readonly c = signal<ServiceCaseView | null>(null);
  protected readonly list = signal<GuardianshipView[]>([]);
  protected readonly view = signal<GapStepsView | null>(null);
  protected readonly state = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly notice = signal('');
  protected readonly busy = signal(false);
  protected readonly date = shortDate;
  protected readonly statusOf = statusOf;
  protected readonly statusLabel = (s: string) => STATUS[s] ?? s;

  protected readonly current = computed(() => {
    const s = this.step();
    return isGapStep(s) ? s : 'application';
  });
  protected readonly g = computed(() => this.list().find((x) => x.id === this.gid()) ?? null);
  /** The child: the guardianship's, else the Proceed's. */
  protected readonly childId = computed(() => this.g()?.childPersonId ?? this.child() ?? '');
  protected readonly childMember = computed(
    () => this.c()?.members.find((m) => m.personId === this.childId()) ?? null,
  );
  protected readonly childName = computed(() => personName(this.childMember()?.person));
  protected readonly canWork = computed(() => !!this.c()?.isFamilyWorker && this.c()?.status === 'open');
  /** A child in care with no guardianship yet can start one here (the API checks the plan). */
  protected readonly canStart = computed(
    () =>
      this.canWork() &&
      !!this.childId() &&
      !!this.c()?.removals.some(
        (r) =>
          r.childPersonId === this.childId() && (r.status === 'in-care' || r.status === 'exit-requested'),
      ),
  );
  protected readonly currentStep = computed(
    () => this.view()?.steps.find((s) => s.key === this.current()) ?? null,
  );
  /** The step's component, when the step is in this release. */
  protected readonly component = computed(() => {
    const s = this.currentStep();
    return s?.available ? (GAP_STEP_COMPONENTS[s.key] ?? null) : null;
  });
  protected readonly context = computed<GapStepContext | null>(() => {
    const c = this.c();
    const g = this.g();
    const step = this.currentStep();
    if (!c || !g || !step) return null;
    return {
      caseView: c,
      guardianship: g,
      step,
      editable: this.canWork() && g.status === 'planning' && !step.locked,
      reload: (message) => this.reload(message),
    };
  });
  /** The header's facts: the child's identity and the guardians (the provider household). */
  protected readonly meta = computed(() => {
    const p = this.childMember()?.person;
    const info = this.g()?.disclosureInfo;
    // Increment 269 (GAP1-18): the application's guardians (filled in from the placement) come first.
    const id = this.g()?.applicationInfo?.identity;
    const guardian = (pos: 'primary' | 'secondary') =>
      id?.[pos]?.name ?? info?.guardians.find((x) => x.position === pos)?.name ?? null;
    return [
      { label: 'Child', value: this.childName() },
      { label: 'Person ID', value: p ? personIdOf(p) || '—' : '—' },
      { label: 'Date of birth', value: p?.birthDate ? this.date(p.birthDate) : 'Not recorded' },
      { label: 'Gender', value: p?.sex ? this.codes.label('sex', p.sex) : 'Not recorded' },
      { label: 'Primary guardian', value: guardian('primary') ?? 'Not chosen' },
      { label: 'Secondary guardian', value: guardian('secondary') ?? '—' },
      {
        label: 'Guardian provider ID',
        value: id?.primary
          ? `${id.primary.providerId} · ${id.primary.providerName}`
          : info?.providerId
            ? `${info.providerId}${info.providerName ? ' · ' + info.providerName : ''}`
            : '—',
      },
    ];
  });

  constructor() {
    void this.codes.load('sex');
    effect(() => {
      const id = this.id();
      const gid = this.gid();
      untracked(() => void this.load(id, gid));
    });
  }

  private async load(id: string, gid: string | undefined): Promise<void> {
    this.problem.set(null);
    try {
      const [c, list] = await Promise.all([
        this.api.serviceCase(id),
        this.api.caseworkGet<GuardianshipView[]>(`cases/${id}/guardianships`),
      ]);
      this.c.set(c);
      this.list.set(list);
      if (!gid) {
        // Proceed: the child's guardianship in planning, else the latest one.
        const mine = list.filter((x) => x.childPersonId === this.child());
        const found = mine.find((x) => x.status === 'planning') ?? mine[0];
        if (found) {
          void this.router.navigate(gapStepRoute(id, found.id, 'application'), { replaceUrl: true });
          return;
        }
        this.view.set(null);
      } else {
        this.view.set(await this.api.caseworkGet<GapStepsView>(`guardianships/${gid}/steps`));
      }
      this.state.set('ready');
    } catch (err) {
      this.problem.set(toProblem(err));
      this.state.set('error');
    }
  }

  /** A step saved: reload the record, the steps and the rail, then confirm. */
  protected async reload(message: string): Promise<void> {
    await this.load(this.id(), this.gid());
    this.notice.set(message);
  }

  protected async start(): Promise<void> {
    this.problem.set(null);
    this.busy.set(true);
    try {
      const row = await this.api.casework<{ id: string }>(`cases/${this.id()}/guardianships`, {
        childPersonId: this.childId(),
      });
      this.notice.set('Guardianship planning started.');
      await this.router.navigate(gapStepRoute(this.id(), row.id, 'application'));
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
