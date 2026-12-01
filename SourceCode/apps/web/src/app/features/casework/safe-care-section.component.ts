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
import { FormsModule } from '@angular/forms';
import type { FormDefinition, FormResponse } from '@ccwis/engine-forms';
import {
  AlertComponent,
  ChecklistComponent,
  type FormContext,
  FormRendererComponent,
  IconComponent,
  StatusChipComponent,
} from '@ccwis/design/angular';
import { CcwisApi, type SafeCarePlanView, type ServiceCaseView } from '../../core/api/ccwis-api';
import type { StaffRef } from '../../core/api/common-types';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { SessionService } from '../../core/session/session.service';
import { CodeLabels, formCodeTables, personName, statusOf } from '../../shared/labels';

const STATUS_LABELS: Record<string, string> = {
  draft: 'Draft',
  // Increment 174 (CJAMS suite r70): a submitted plan reads "Review".
  submitted: 'Review',
  returned: 'Returned for changes',
  approved: 'Current plan',
  superseded: 'Replaced',
};
const FORMS = { pads: 'casework.pads', plan: 'casework.plan-of-safe-care' } as const;

/**
 * Plans of Safe Care for substance-exposed newborns (CAPTA; increment 17). Increment 174 (CJAMS
 * regression suite "Risk of Harm" r42-71): "Create Plan of Safe Care (POSC)" once a SEN newborn is on
 * the case and the PADS assessment is approved; the eight-section form with Section I filled from
 * the case; Submit for Approval to a chosen supervisor; the plan then reads "Review".
 */
@Component({
  selector: 'ccwis-safe-care-section',
  imports: [
    FormsModule,
    AlertComponent,
    ChecklistComponent,
    FormRendererComponent,
    IconComponent,
    StatusChipComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './safe-care-section.component.html',
  styleUrl: './removals-section.component.css',
})
export class SafeCareSectionComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly session = inject(SessionService);
  protected readonly codes = inject(CodeLabels);
  readonly case = input.required<ServiceCaseView>();
  readonly changed = output<string>();

  protected readonly plans = signal<SafeCarePlanView[]>([]);
  protected readonly forms = signal<{ pads: FormDefinition; plan: FormDefinition } | null>(null);
  protected readonly context = signal<FormContext>({});
  protected readonly supervisors = signal<StaffRef[]>([]);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly statusOf = statusOf;
  protected readonly label = (s: string) => STATUS_LABELS[s] ?? s;
  protected childPersonId = '';
  protected supervisorId = '';

  protected readonly canWork = computed(() => this.case().isFamilyWorker && this.case().status === 'open');
  protected readonly children = computed(() => this.case().members.filter((m) => m.roles.includes('child')));
  /** Infants whose latest plan is approved or absent can start a new version. */
  protected readonly canStart = computed(() =>
    this.children().filter((m) => {
      const latest = this.plans().find((p) => p.childPersonId === m.personId);
      return !latest || ['approved', 'superseded'].includes(latest.status);
    }),
  );

  async ngOnInit(): Promise<void> {
    try {
      const [pads, plan, context] = await Promise.all([
        this.api.form(FORMS.pads),
        this.api.form(FORMS.plan),
        this.api.caseworkGet<FormContext>(`cases/${this.case().id}/safe-care-context`),
      ]);
      await this.codes.load(...formCodeTables(pads.definition), ...formCodeTables(plan.definition));
      this.forms.set({ pads: pads.definition, plan: plan.definition });
      this.context.set(context);
      if (this.canWork()) {
        const me = this.session.session()?.userId;
        this.supervisors.set((await this.api.users('casework.case.approve')).filter((s) => s.id !== me));
      }
    } catch (err) {
      this.problem.set(toProblem(err));
    }
    await this.load();
  }

  protected async load(): Promise<void> {
    try {
      this.plans.set(await this.api.safeCarePlans(this.case().id));
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected childName(personId: string): string {
    return personName(this.case().members.find((m) => m.personId === personId)?.person);
  }

  /** A plan started before increment 174 still records the PADS screening inside the plan. */
  protected needsPads(p: SafeCarePlanView): boolean {
    return p.checks.some((c) => c.key === 'pads-recorded');
  }

  protected options(form: FormDefinition): Record<string, { key: string; label: string }[]> {
    return {
      ...Object.fromEntries(formCodeTables(form).map((t) => [t, this.codes.options(t)])),
      'case.persons': this.case().members.map((m) => ({ key: m.personId, label: personName(m.person) })),
    };
  }

  protected answer(r: FormResponse | null, key: string, table?: string): string {
    const v = r?.[key];
    if (v === undefined || v === null || v === '') return '—';
    return table ? this.codes.label(table, String(v)) : String(v);
  }

  protected start = () =>
    this.run(async () => {
      await this.api.casework(`cases/${this.case().id}/safe-care-plans`, {
        childPersonId: this.childPersonId,
      });
      this.childPersonId = '';
      return 'Plan of Safe Care started.';
    });

  protected saveForm = (p: SafeCarePlanView, which: 'pads' | 'plan', answers: FormResponse) =>
    this.run(async () => {
      await this.api.caseworkPut(`safe-care-plans/${p.id}/${which}`, { answers }, p.version);
      return which === 'pads' ? 'Caregiver screening saved.' : 'Plan of Safe Care saved.';
    });

  protected submit = (p: SafeCarePlanView) =>
    this.run(async () => {
      await this.api.casework(`safe-care-plans/${p.id}/transitions/submit`, {
        ...(this.supervisorId ? { supervisorId: this.supervisorId } : {}),
      });
      return 'Safe care plan request has been submitted to the supervisor successfully.';
    });

  private async run(work: () => Promise<string>): Promise<void> {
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
