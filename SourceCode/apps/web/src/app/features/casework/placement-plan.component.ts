import {
  ChangeDetectionStrategy,
  Component,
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
  FormRendererComponent,
  IconComponent,
  shortDate,
  StatusChipComponent,
} from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { agencyToday } from '../../core/session/session.service';
import { CodeLabels, formCodeTables } from '../../shared/labels';

interface Signature {
  role: string;
  name: string;
  signedOn: string | null;
  notSignedReason: string | null;
}
interface PlanView {
  id: string;
  versionNo: number;
  /** Increment 132: the row version, sent as If-Match. */
  version: number;
  status: string;
  completedOn: string | null;
  courtApprovedOn: string | null;
  answers: FormResponse | null;
  signatures: Signature[];
  checks: { key: string; label: string; met: boolean; detail: string }[];
}

const STATUS: Record<string, string> = {
  draft: 'Draft',
  completed: 'Completed',
  superseded: 'Replaced',
};

/**
 * The out-of-home placement plan of a removal (Minn. Stat. 260C.212 subd. 1; increment 28): the
 * configured plan form, the signatures (or why someone did not sign), completion and the court's
 * approval date.
 */
@Component({
  selector: 'ccwis-placement-plan',
  imports: [
    IconComponent,
    FormsModule,
    AlertComponent,
    ChecklistComponent,
    FormRendererComponent,
    StatusChipComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './placement-plan.component.html',
  styleUrl: './removals-section.component.css',
})
export class PlacementPlanComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly removalId = input.required<string>();
  readonly canWork = input(false);
  readonly changed = output<string>();

  protected readonly plans = signal<PlanView[]>([]);
  protected readonly form = signal<FormDefinition | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly date = shortDate;
  protected readonly label = (s: string) => STATUS[s] ?? s;
  protected signatures: Record<string, Signature[]> = {};
  protected courtOn: Record<string, string> = {};

  async ngOnInit(): Promise<void> {
    try {
      const f = (await this.api.form('casework.placement-plan')).definition;
      await this.codes.load('plan-signatory', ...formCodeTables(f));
      this.form.set(f);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
    await this.load();
  }

  private async load(): Promise<void> {
    try {
      const plans = await this.api.caseworkGet<PlanView[]>(`removals/${this.removalId()}/placement-plans`);
      for (const p of plans) if (p.status === 'completed') this.courtOn[p.id] ??= agencyToday();
      this.plans.set(plans);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected hasDraft(): boolean {
    return this.plans().some((p) => p.status === 'draft');
  }

  protected options(form: FormDefinition): Record<string, { key: string; label: string }[]> {
    return Object.fromEntries(formCodeTables(form).map((t) => [t, this.codes.options(t)]));
  }

  protected signaturesFor(p: PlanView): Signature[] {
    return (this.signatures[p.id] ??= p.signatures.length
      ? p.signatures.map((s) => ({ ...s }))
      : [
          { role: 'parent', name: '', signedOn: null, notSignedReason: null },
          { role: 'agency', name: '', signedOn: null, notSignedReason: null },
        ]);
  }

  protected addSignature(p: PlanView): void {
    this.signaturesFor(p).push({ role: '', name: '', signedOn: null, notSignedReason: null });
  }

  protected start = () =>
    this.run(async () => {
      await this.api.casework(`removals/${this.removalId()}/placement-plans`);
      return 'Placement plan started.';
    });

  protected saveForm = (p: PlanView, answers: FormResponse) =>
    this.run(async () => {
      await this.api.caseworkPut(`placement-plans/${p.id}/form`, { answers }, p.version);
      return 'Placement plan saved.';
    });

  protected saveSignatures = (p: PlanView) =>
    this.run(async () => {
      await this.api.caseworkPut(
        `placement-plans/${p.id}/signatures`,
        {
          signatures: this.signaturesFor(p)
            .filter((s) => s.role && s.name.trim())
            .map((s) => ({
              role: s.role,
              name: s.name,
              ...(s.signedOn ? { signedOn: s.signedOn } : {}),
              ...(s.notSignedReason?.trim() ? { notSignedReason: s.notSignedReason } : {}),
            })),
        },
        p.version,
      );
      delete this.signatures[p.id];
      return 'Signatures saved.';
    });

  protected complete = (p: PlanView) =>
    this.run(async () => {
      await this.api.casework(`placement-plans/${p.id}/transitions/complete`);
      return 'Placement plan completed.';
    });

  protected recordCourt = (p: PlanView) =>
    this.run(async () => {
      await this.api.caseworkPut(
        `placement-plans/${p.id}/court-approval`,
        { approvedOn: this.courtOn[p.id] },
        p.version,
      );
      return 'Court approval recorded.';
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
