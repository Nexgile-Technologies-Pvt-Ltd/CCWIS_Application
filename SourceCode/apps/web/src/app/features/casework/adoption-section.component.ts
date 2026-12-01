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
import type { FormDefinition, FormResponse } from '@ccwis/engine-forms';
import {
  AlertComponent,
  ChecklistComponent,
  FormRendererComponent,
  IconComponent,
  shortDate,
  StatusChipComponent,
} from '@ccwis/design/angular';
import { type AdoptionView, CcwisApi, type Provider, type ServiceCaseView } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CaseFormPanelComponent } from './case-form-panel.component';
import { CodeLabels, formCodeTables, personName, statusOf } from '../../shared/labels';

const STATUS: Record<string, string> = {
  planning: 'Finding an adoptive family',
  matched: 'Adoptive family selected',
  placed: 'In the pre-adoptive home',
  finalised: 'Adoption finalised',
  withdrawn: 'Withdrawn',
};
const DISCLOSURE: Record<string, string> = {
  none: 'Not sent',
  submitted: 'Waiting for the supervisor',
  returned: 'Returned for changes',
  approved: 'Approved',
};

const BREAK: Record<string, string> = {
  none: 'Break the link is not started',
  submitted: 'Break the link is waiting for the supervisor',
  returned: 'Break the link was returned for changes',
  approved: 'Break the link is approved',
};

interface Matching {
  diligentSearchOn: string;
  matchingReviewOn: string;
  recruitment: Record<string, boolean>;
  adoptiveProviderId: string;
  homeStudyApprovedOn: string;
  selectedOn: string;
}

/**
 * Adoption up to finalisation (model2.json `rfs-adoption`, FD 07; increment 21): finding and
 * selecting the family, the pre-adoptive placement, the disclosure and finalisation, each step
 * with the prerequisites the server checks.
 */
@Component({
  selector: 'ccwis-adoption-section',
  imports: [
    RouterLink,
    CaseFormPanelComponent,
    FormsModule,
    AlertComponent,
    ChecklistComponent,
    FormRendererComponent,
    IconComponent,
    StatusChipComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './adoption-section.component.html',
  styleUrl: './removals-section.component.css',
})
export class AdoptionSectionComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly case = input.required<ServiceCaseView>();
  readonly changed = output<string>();
  /** Increment 280: on the adoption planning page, the one adoption shown and which part of it. */
  readonly adoptionId = input<string>('');
  /** Increment 281: `steps` = the agency's adoption steps only (the planning stop has its sub-steps). */
  readonly part = input<'all' | 'planning' | 'break' | 'steps'>('all');

  protected readonly adoptions = signal<AdoptionView[]>([]);
  protected families: Record<
    string,
    { maritalStatus: string; relationship: Record<string, boolean>; jurisdiction: string }
  > = {};
  protected familyFor(a: AdoptionView) {
    return (this.families[a.id] ??= {
      maritalStatus: a.adoptiveMaritalStatus ?? '',
      relationship: Object.fromEntries((a.adoptiveRelationship ?? []).map((r) => [r, true])),
      jurisdiction: a.adoptionJurisdiction ?? '',
    });
  }
  protected saveFamily = (a: AdoptionView) =>
    this.run(async () => {
      const f = this.familyFor(a);
      // Increment 132 (F4 phase 1): send the version read, so a later edit elsewhere is not overwritten.
      await this.api.caseworkPut(
        `adoptions/${a.id}/family`,
        {
          maritalStatus: f.maritalStatus || null,
          relationship: Object.keys(f.relationship).filter((k) => f.relationship[k]),
          jurisdiction: f.jurisdiction || null,
        },
        a.version,
      );
      delete this.families[a.id];
      return 'Adoptive family details saved.';
    });
  protected readonly providers = signal<Provider[]>([]);
  protected readonly disclosureForm = signal<FormDefinition | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly date = shortDate;
  protected readonly statusOf = statusOf;
  protected readonly label = (s: string) => STATUS[s] ?? s;
  protected readonly disclosureLabel = (s: string) => DISCLOSURE[s] ?? s;
  /** Increment 283: the break the link status in words. */
  protected readonly breakLabel = (s: string) => BREAK[s] ?? s;
  protected childPersonId = '';
  protected matching: Record<string, Matching> = {};
  protected withdrawReason: Record<string, string> = {};

  /** The adoptions shown: all of the case, or the planning page's one. */
  protected readonly shown = computed(() =>
    this.adoptionId() ? this.adoptions().filter((a) => a.id === this.adoptionId()) : this.adoptions(),
  );
  protected readonly canWork = computed(() => this.case().isFamilyWorker && this.case().status === 'open');
  /** Children in care without an adoption in progress. */
  protected readonly startable = computed(() => {
    const inCare = new Set(
      this.case()
        .removals.filter((r) => r.status !== 'ended')
        .map((r) => r.childPersonId),
    );
    const busy = new Set(
      this.adoptions()
        .filter((a) => !['finalised', 'withdrawn'].includes(a.status))
        .map((a) => a.childPersonId),
    );
    return this.case().members.filter((m) => inCare.has(m.personId) && !busy.has(m.personId));
  });

  async ngOnInit(): Promise<void> {
    try {
      const [providers, form] = await Promise.all([
        this.api.providers(),
        this.api.form('casework.adoption-disclosure'),
        this.codes.load(
          'adoption-recruitment',
          'adoptive-marital-status',
          'adoptive-relationship',
          'adoption-jurisdiction',
        ),
      ]);
      await this.codes.load(...formCodeTables(form.definition));
      this.providers.set(providers);
      this.disclosureForm.set(form.definition);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
    await this.load();
  }

  protected async load(): Promise<void> {
    try {
      this.adoptions.set(await this.api.adoptions(this.case().id));
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected name(personId: string): string {
    return personName(this.case().members.find((m) => m.personId === personId)?.person);
  }

  protected providerName(id: string | null): string {
    return this.providers().find((p) => p.id === id)?.name ?? 'Not selected';
  }

  protected matchingFor(a: AdoptionView): Matching {
    return (this.matching[a.id] ??= {
      diligentSearchOn: a.diligentSearchOn ?? '',
      matchingReviewOn: a.matchingReviewOn ?? '',
      recruitment: Object.fromEntries(a.recruitment.map((r) => [r, true])),
      adoptiveProviderId: a.adoptiveProviderId ?? '',
      homeStudyApprovedOn: a.homeStudyApprovedOn ?? '',
      selectedOn: a.selectedOn ?? '',
    });
  }

  protected options(form: FormDefinition): Record<string, { key: string; label: string }[]> {
    return Object.fromEntries(formCodeTables(form).map((t) => [t, this.codes.options(t)]));
  }

  protected start = () =>
    this.run(async () => {
      await this.api.casework(`cases/${this.case().id}/adoptions`, { childPersonId: this.childPersonId });
      this.childPersonId = '';
      return 'Adoption started. The matching review is due in 21 days.';
    });

  protected saveMatching = (a: AdoptionView) =>
    this.run(async () => {
      const m = this.matchingFor(a);
      await this.api.caseworkPut(
        `adoptions/${a.id}/matching`,
        {
          diligentSearchOn: m.diligentSearchOn || null,
          matchingReviewOn: m.matchingReviewOn || null,
          recruitment: Object.keys(m.recruitment).filter((k) => m.recruitment[k]),
          adoptiveProviderId: m.adoptiveProviderId || null,
          homeStudyApprovedOn: m.homeStudyApprovedOn || null,
          selectedOn: m.selectedOn || null,
        },
        a.version,
      );
      delete this.matching[a.id];
      return 'Search and matching saved.';
    });

  protected step = (a: AdoptionView, action: 'match' | 'place' | 'finalise' | 'withdraw') =>
    this.run(async () => {
      await this.api.casework(`adoptions/${a.id}/transitions/${action}`, {
        ...(action === 'withdraw' ? { reason: this.withdrawReason[a.id] ?? '' } : {}),
      });
      return {
        match: 'Adoptive family selected.',
        place: 'Pre-adoptive placement confirmed.',
        finalise: 'Adoption finalised.',
        withdraw: 'Adoption plan withdrawn.',
      }[action];
    });

  protected saveDisclosure = (a: AdoptionView, answers: FormResponse) =>
    this.run(async () => {
      await this.api.caseworkPut(`adoptions/${a.id}/disclosure`, { answers }, a.version);
      return 'Disclosure saved.';
    });

  protected submitDisclosure = (a: AdoptionView) =>
    this.run(async () => {
      await this.api.casework(`adoptions/${a.id}/disclosure/submit`);
      return 'Disclosure sent to your supervisor.';
    });

  /** Increment 178: a panel saved; reload and show its message. */
  protected async reloadWith(message: string): Promise<void> {
    await this.load();
    this.changed.emit(message);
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
