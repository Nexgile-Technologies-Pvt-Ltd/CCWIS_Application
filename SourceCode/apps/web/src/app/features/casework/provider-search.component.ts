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
import { AlertComponent, IconComponent } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels } from '../../shared/labels';
import { placementProblemLines } from './placement-entry';

/** Increment 250's search result row (the B6 columns, the PLACEMENT DETAILS and the conditions). */
export interface FoundProvider {
  readonly providerId: string;
  readonly externalId: string;
  readonly name: string;
  readonly programName?: string | null;
  readonly preferred?: boolean;
  readonly vacancy?: number;
  readonly available: number;
  readonly placementStructures?: readonly string[];
  readonly category?: string | null;
  readonly type: string;
  readonly county: string | null;
  readonly agencyOffice?: string | null;
  readonly address: string | null;
  readonly phone?: string | null;
  readonly organizationName?: string | null;
  readonly primaryWorker?: string | null;
  readonly eligible: boolean;
  readonly selectable: boolean;
  readonly conditions: readonly { message: string }[];
}

const TABLES = [
  'provider-type',
  'placement-structure',
  'placement-provider-category',
  'placement-child-characteristic',
  'bundled-placement-service',
  'sex',
];
const AGES = Array.from({ length: 22 }, (_, i) => i);
const BLANK = {
  sector: '',
  firstName: '',
  middleName: '',
  lastName: '',
  providerName: '',
  childCharacteristic: '',
  placementStructure: '',
  agencyOffice: '',
  bundledService: '',
  zip: '',
  providerId: '',
  youngestAge: '',
  oldestAge: '',
  gender: '',
  age: '',
};

/**
 * Increment 189 (OOH-28): Search Provider, beside the ranked match.
 *
 * Increment 243 (spec part B, B6 "Search"): the B6 fields (PUBLIC/PRIVATE with its hint, the names,
 * Child Characteristics, Placement Structure, Agency office, Bundled Placement Services, Zip Code,
 * Provider ID, Youngest, Oldest, Gender and Choose Age), Clear and Search; then the results grid
 * SELECT / PROVIDER ID / PROVIDER NAME / PROGRAM NAME / PREFERRED / VACANCY / PLACEMENT STRUCTURE /
 * PROVIDER CATEGORY / ACTION with Back to search and Next. A provider that cannot take the child
 * cannot be selected, and its row carries the server's B6 message (vacancy or kinship). View map is
 * shown disabled with its reason: it needs a map service (Q-A10).
 */
@Component({
  selector: 'ccwis-provider-search',
  imports: [FormsModule, AlertComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './provider-search.component.html',
  styleUrl: './removals-section.component.css',
})
export class ProviderSearchComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly removalId = input.required<string>();
  readonly canWork = input(false);
  /** Next: the provider chosen from the results; an ineligible one needs an exception reason. */
  readonly chosen = output<{ providerId: string; exception: boolean }>();

  protected readonly results = signal<FoundProvider[] | null>(null);
  /** After a search the criteria fold away; Back to search shows them again, values kept. */
  protected readonly showCriteria = signal(true);
  protected readonly picked = signal('');
  protected readonly open = signal('');
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly lines = placementProblemLines;
  protected readonly ages = AGES;
  protected q = { ...BLANK };

  protected readonly pickedRow = computed(
    () => this.results()?.find((r) => r.providerId === this.picked() && r.selectable) ?? null,
  );

  async ngOnInit(): Promise<void> {
    await this.codes.load(...TABLES).catch(() => undefined);
  }

  protected clear(): void {
    this.q = { ...BLANK };
    this.results.set(null);
    this.picked.set('');
    this.problem.set(null);
    this.showCriteria.set(true);
  }

  protected async search(): Promise<void> {
    this.problem.set(null);
    const skip = this.q.sector === 'public' ? ['providerName'] : ['firstName', 'middleName', 'lastName'];
    const fields = Object.entries(this.q).filter(([k, v]) => !skip.includes(k) && v.trim());
    try {
      const rows = await this.api.caseworkGet<FoundProvider[]>(
        `removals/${this.removalId()}/provider-search?${new URLSearchParams(fields)}`,
      );
      this.results.set(rows);
      this.picked.set('');
      this.open.set('');
      this.showCriteria.set(false);
      this.focusLater('ps-res-h');
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected backToSearch(): void {
    this.showCriteria.set(true);
    this.focusLater('ps-sector-public');
  }

  protected next(): void {
    const row = this.pickedRow();
    if (row) this.chosen.emit({ providerId: row.providerId, exception: !row.eligible });
  }

  protected toggle(id: string): void {
    this.open.update((o) => (o === id ? '' : id));
  }

  protected structures(r: FoundProvider): string {
    const codes = r.placementStructures ?? [];
    return codes.length
      ? codes.map((c) => this.codes.label('placement-structure', c)).join(', ')
      : this.codes.label('provider-type', r.type);
  }

  protected category(r: FoundProvider): string {
    return r.category ? this.codes.label('placement-provider-category', r.category) : '—';
  }

  private focusLater(id: string): void {
    setTimeout(() => document.getElementById(id)?.focus());
  }
}
