import { RouterLink } from '@angular/router';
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
import {
  AlertComponent,
  ChecklistComponent,
  IconComponent,
  kitTone,
  shortDate,
  StatusChipComponent,
} from '@ccwis/design/angular';
import { CcwisApi, type Provider, type ServiceCaseView } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels, personName, statusOf } from '../../shared/labels';
import type { GapStep, GapStepKey, GuardianshipView } from '../../core/api/guardianship-types';
import { GAP_STEP_ICONS, gapStepRoute, stepStatusText } from './guardianship-steps';

interface Details {
  guardianProviderId: string;
  applicationOn: string;
  homeStudyOn: string;
  disclosureOn: string;
  maritalStatus: string;
  relationship: Record<string, boolean>;
  jurisdiction: string;
}

const STATUS: Record<string, string> = {
  planning: 'Planning the guardianship',
  finalised: 'Guardianship granted',
  withdrawn: 'Withdrawn',
};

/**
 * Guardianship by a relative from foster care (reference GAP flow, FD 06; increment 43): the
 * relative's home, the application, the suitability report and the disclosure checklist, the
 * prerequisites the server checks. Increment 270 (Q6): saving the closing checklist on the planning
 * page grants the guardianship; there is no Finalise button here.
 */
@Component({
  selector: 'ccwis-guardianship-section',
  imports: [IconComponent, RouterLink, FormsModule, AlertComponent, ChecklistComponent, StatusChipComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './guardianship-section.component.html',
  styleUrl: './removals-section.component.css',
  // Increment 268: the planning steps list.
  styles:
    '.gap-steps ol { list-style: none; margin: 0 0 var(--space-3); padding: 0; display: grid; gap: var(--space-2); } .gap-steps li { display: flex; flex-wrap: wrap; gap: var(--space-2); align-items: baseline; }',
})
export class GuardianshipSectionComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly case = input.required<ServiceCaseView>();
  readonly changed = output<string>();

  protected readonly guardianships = signal<GuardianshipView[]>([]);
  protected readonly providers = signal<Provider[]>([]);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly date = shortDate;
  protected readonly statusOf = statusOf;
  protected readonly label = (s: string) => STATUS[s] ?? s;
  protected readonly canWork = computed(() => this.case().isFamilyWorker && this.case().status === 'open');
  protected readonly children = computed(() =>
    this.case().removals.filter((r) => r.status === 'in-care' || r.status === 'exit-requested'),
  );
  protected startChild = '';
  protected details: Record<string, Details> = {};
  protected withdrawReason: Record<string, string> = {};

  async ngOnInit(): Promise<void> {
    try {
      await this.codes.load('adoptive-marital-status', 'adoptive-relationship', 'adoption-jurisdiction');
      this.providers.set(await this.api.providers());
    } catch (err) {
      this.problem.set(toProblem(err));
    }
    await this.load();
  }

  private async load(): Promise<void> {
    try {
      this.guardianships.set(
        await this.api.caseworkGet<GuardianshipView[]>(`cases/${this.case().id}/guardianships`),
      );
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected name(personId: string): string {
    return personName(this.case().members.find((m) => m.personId === personId)?.person);
  }

  protected providerName(id: string | null): string {
    return this.providers().find((p) => p.id === id)?.name ?? 'Not chosen';
  }

  protected detailsFor(g: GuardianshipView): Details {
    return (this.details[g.id] ??= {
      guardianProviderId: g.guardianProviderId ?? '',
      applicationOn: g.applicationOn ?? '',
      homeStudyOn: g.homeStudyOn ?? '',
      disclosureOn: g.disclosureOn ?? '',
      maritalStatus: g.maritalStatus ?? '',
      relationship: Object.fromEntries(g.relationship.map((r) => [r, true])),
      jurisdiction: g.jurisdiction ?? '',
    });
  }

  protected start = () =>
    this.run(async () => {
      await this.api.casework(`cases/${this.case().id}/guardianships`, { childPersonId: this.startChild });
      this.startChild = '';
      return 'Guardianship planning started.';
    });

  protected save = (g: GuardianshipView) =>
    this.run(async () => {
      const d = this.detailsFor(g);
      // Increment 132 (F4 phase 1): send the version read, so another user's edit is not overwritten.
      await this.api.caseworkPut(
        `guardianships/${g.id}`,
        {
          guardianProviderId: d.guardianProviderId || null,
          applicationOn: d.applicationOn || null,
          homeStudyOn: d.homeStudyOn || null,
          disclosureOn: d.disclosureOn || null,
          maritalStatus: d.maritalStatus || null,
          relationship: Object.keys(d.relationship).filter((k) => d.relationship[k]),
          jurisdiction: d.jurisdiction || null,
        },
        g.version,
      );
      delete this.details[g.id];
      return 'Guardianship details saved.';
    });

  /** Increment 270 (Q6): the tab only withdraws; saving the closing checklist grants the guardianship. */
  protected step = (g: GuardianshipView, action: 'withdraw') =>
    this.run(async () => {
      await this.api.casework(`guardianships/${g.id}/transitions/${action}`, {
        reason: this.withdrawReason[g.id] ?? '',
      });
      return 'Guardianship plan withdrawn.';
    });

  /** Increment 268: the planning page's steps, with their status, from the tab. */
  protected readonly stepStatus = (s: GapStep) => stepStatusText(s);
  protected readonly tone = kitTone;
  protected icon(key: GapStepKey) {
    return GAP_STEP_ICONS[key];
  }
  protected stepRoute(g: GuardianshipView, key: GapStepKey): string[] {
    return gapStepRoute(this.case().id, g.id, key);
  }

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
