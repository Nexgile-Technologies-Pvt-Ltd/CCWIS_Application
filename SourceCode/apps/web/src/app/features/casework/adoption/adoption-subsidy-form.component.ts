import {
  ChangeDetectionStrategy,
  Component,
  computed,
  type ElementRef,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ChecklistComponent, IconComponent, shortDate } from '@ccwis/design/angular';
import type {
  AdoptionAgreementList,
  AdoptionAgreementRow,
  AdoptionAgreementTerms,
  AdoptiveProvider,
} from '../../../core/api/adoption-subsidy-types';
import { toProblem } from '../../../core/api/api';
import { CcwisApi } from '../../../core/api/ccwis-api';
import type { AgreementSignatureInput, AgreementSigner } from '../../../core/api/subsidy-agreement-types';
import { CodeLabels } from '../../../shared/labels';
import { GapAgreementSignatureComponent } from '../gap-agreement-signature.component';
import { ADOPTION_SIGNERS, blankTerms, newTerms, termsOf } from './adoption-subsidy';

export const SIGNATURE_MESSAGE = 'Please add a signature.';

interface ProviderHit {
  readonly id: string;
  readonly externalId: string;
  readonly name: string;
}

/**
 * Increment 282 (ADP3-23…3-30; defect D7): the adoption subsidy agreement form of the Adoption subsidy
 * stop. The start date is the first payment day (today by default), the end date the child's 18th
 * birthday (read only); the worker chooses the assistance agreement type, finds the adoptive family's
 * provider (adoptive parents 1 and 2 are its caregivers), enters the original signature dates, signs
 * (drawn or typed), answers the subsidy question, and says where the child was placed from and by
 * whom (required). Save as draft keeps an incomplete agreement; Send for approval names every missing
 * field under it. Each message goes when its field changes.
 */
@Component({
  selector: 'ccwis-adoption-subsidy-form',
  imports: [FormsModule, ChecklistComponent, IconComponent, GapAgreementSignatureComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './adoption-subsidy-form.component.html',
  styleUrl: './adoption-subsidy.css',
})
export class AdoptionSubsidyFormComponent {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly caseId = input.required<string>();
  readonly childPersonId = input.required<string>();
  readonly list = input.required<AdoptionAgreementList>();
  readonly agreement = input<AdoptionAgreementRow | null>(null);
  readonly done = output<string>();
  readonly cancelled = output<void>();

  protected readonly signers = ADOPTION_SIGNERS;
  protected readonly date = shortDate;
  protected readonly busy = signal(false);
  protected readonly problem = signal('');
  protected readonly errors = signal<Readonly<Record<string, string>>>({});
  protected m: AdoptionAgreementTerms = blankTerms();
  private signatures: Partial<Record<AgreementSigner, AgreementSignatureInput>> = {};
  /** The provider chosen in the search, until the agreement is saved with it. */
  protected readonly chosen = signal<ProviderHit | null>(null);
  protected readonly single = signal(false);
  protected readonly query = signal('');
  private readonly all = signal<readonly ProviderHit[]>([]);
  protected readonly hits = computed(() => {
    const q = this.query().trim().toLowerCase();
    const list = this.all();
    return (q ? list.filter((p) => `${p.name} ${p.externalId}`.toLowerCase().includes(q)) : list).slice(
      0,
      20,
    );
  });
  private readonly searchDialog = viewChild<ElementRef<HTMLDialogElement>>('search');

  /** The provider shown: the one chosen now, else the saved one, else the adoptive family's. */
  protected readonly provider = computed<AdoptiveProvider | ProviderHit | null>(
    () => this.chosen() ?? this.agreement()?.provider1 ?? this.list().defaults.provider,
  );
  protected readonly parents = computed(() => {
    if (this.chosen()) return { parent1: null, parent2: null, provider2Id: null };
    const a = this.agreement();
    if (a) return { parent1: a.parent1, parent2: a.parent2, provider2Id: a.provider2Id };
    const p = this.list().defaults.provider;
    return {
      parent1: p?.caregiver1 ?? null,
      parent2: p?.caregiver2 ?? null,
      provider2Id: p?.caregiver2 ? p.providerId : null,
    };
  });

  constructor() {
    void this.codes.load('subsidy-agreement-type', 'subsidy-placed-from', 'subsidy-placed-by');
    effect(() => {
      const a = this.agreement();
      const defaults = this.list().defaults;
      untracked(() => {
        this.m = a ? termsOf(a) : newTerms(defaults);
        this.single.set(this.m.singleParent);
        this.signatures = {};
        this.chosen.set(null);
        this.errors.set({});
      });
    });
  }

  protected criteria() {
    return (this.agreement()?.checks ?? []).map((c) => ({ label: c.label, met: c.met, detail: c.detail }));
  }
  protected error(field: string): string | null {
    return this.errors()[field] ?? null;
  }
  protected touched(field: string): void {
    if (!this.errors()[field]) return;
    const { [field]: _gone, ...rest } = this.errors();
    this.errors.set(rest);
  }
  protected setSingle(v: boolean): void {
    this.m.singleParent = v;
    this.single.set(v);
  }
  protected signed(signer: AgreementSigner, v: AgreementSignatureInput): void {
    this.signatures = { ...this.signatures, [signer]: v };
    this.touched(`signatures.${signer}`);
  }
  protected signatureOf(signer: AgreementSigner) {
    return this.agreement()?.signatures[signer];
  }
  protected shownSigners() {
    return this.signers.filter((s) => !(s.key === 'signer2' && this.single()));
  }

  protected async openSearch(): Promise<void> {
    this.searchDialog()?.nativeElement.showModal();
    if (!this.all().length) {
      try {
        this.all.set(await this.api.providers());
      } catch (err) {
        this.problem.set(toProblem(err).message);
      }
    }
  }
  protected closeSearch(): void {
    this.searchDialog()?.nativeElement.close();
  }
  protected pick(p: ProviderHit): void {
    this.chosen.set({ id: p.id, externalId: p.externalId, name: p.name });
    this.m.provider1RefId = p.id;
    this.touched('provider1RefId');
    this.closeSearch();
  }
  protected providerId(p: AdoptiveProvider | ProviderHit): string {
    return 'providerId' in p ? p.providerId : p.externalId;
  }

  protected print(): void {
    window.print();
  }

  protected async save(send: boolean): Promise<void> {
    if (send && !this.signaturesPresent()) return;
    this.busy.set(true);
    this.problem.set('');
    try {
      const body = { ...this.m, signatures: this.signatures };
      const a = this.agreement();
      const saved = (
        a
          ? await this.api.financePut(`adoption-subsidy-agreements/${a.id}`, body, a.version)
          : await this.api.financePost(`cases/${this.caseId()}/adoption-subsidy-agreements`, {
              childPersonId: this.childPersonId(),
              ...body,
            })
      ) as { id: string };
      if (send) {
        const out = (await this.api.financePost(
          `adoption-subsidy-agreements/${saved.id}/transitions/submit`,
        )) as { message?: string } | null;
        this.done.emit(out?.message ?? 'Subsidy agreement submitted successfully.');
      } else this.done.emit('Adoption subsidy agreement saved as a draft.');
    } catch (err) {
      const p = toProblem(err);
      this.errors.set(Object.fromEntries(p.details.map((d) => [d.field ?? '', d.message])));
      this.problem.set(p.details.length ? 'Check the highlighted fields.' : p.message);
    } finally {
      this.busy.set(false);
    }
  }

  /** The two required signatures say so before anything is sent. */
  private signaturesPresent(): boolean {
    const missing: Record<string, string> = {};
    for (const s of this.signers.filter((x) => x.required)) {
      const now = s.key in this.signatures ? this.signatures[s.key] : this.signatureOf(s.key);
      if (!now) missing[`signatures.${s.key}`] = SIGNATURE_MESSAGE;
    }
    if (!Object.keys(missing).length) return true;
    this.errors.set({ ...this.errors(), ...missing });
    this.problem.set('Check the highlighted fields.');
    return false;
  }
}
