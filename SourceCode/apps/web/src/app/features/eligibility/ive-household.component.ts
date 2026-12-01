import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  type OnChanges,
  type OnInit,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlertComponent, IconComponent, shortDate } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import type {
  DeemedIncome,
  Household,
  HouseholdAsset,
  HouseholdIncome,
} from '../../core/api/eligibility-types';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels } from '../../shared/labels';
import { assetExtra, type AssetDraft, IveAssetsComponent } from './ive-assets.component';

interface IncomeDraft {
  source: string;
  earned: boolean;
  frequency: string;
  amount: number | null;
  // Increment 170 (CJAMS Add Income, FD 11 img4).
  verification: string;
  disregard: string;
  startOn: string;
  endOn: string;
  note: string;
  // Increment 183 (FD 11 img4): read-only; the server stamps the entry.
  enteredOn: string;
  enteredBy: string;
  dataSource: string;
}
interface CareDraft {
  childAge: number | null;
  cost: number | null;
}
interface MemberDraft {
  key: string;
  label: string;
  role: string;
  inUnit: boolean;
  fullTimeStudent: boolean;
  dependentsOutsideUnit: number | null;
  paidOut: number | null;
  incomes: IncomeDraft[];
  dependentCare: CareDraft[];
  // Increment 170: the case member, CJAMS "Is income deemed", the member's assets.
  personId: string | null;
  deemed: boolean;
  assets: AssetDraft[];
}
const optCents = (d: number | null) => (d === null ? null : cents(d));
const income = (i: HouseholdIncome): IncomeDraft => ({
  source: i.source,
  earned: i.earned,
  frequency: i.frequency,
  amount: i.amountCents / 100,
  verification: i.verification ?? '',
  disregard: i.disregard ?? '',
  startOn: i.startOn ?? '',
  endOn: i.endOn ?? '',
  note: i.note ?? '',
  enteredOn: i.enteredOn ?? '',
  enteredBy: i.enteredBy ?? '',
  dataSource: i.dataSource ?? '',
});
const asset = (a: HouseholdAsset): AssetDraft => ({
  type: a.type,
  verification: a.verification,
  startOn: a.startOn ?? '',
  endOn: a.endOn ?? '',
  marketValue: a.marketValueCents / 100,
  faceValue: dollars(a.faceValueCents ?? undefined),
  amountOwed: dollars(a.amountOwedCents ?? undefined),
  disregard: a.disregard ?? '',
  locationName: a.locationName ?? '',
  note: a.note ?? '',
  accountNumber: a.accountNumber ?? '',
  beneficiary: a.beneficiary ?? '',
  address1: a.address1 ?? '',
  address2: a.address2 ?? '',
  city: a.city ?? '',
  state: a.state ?? '',
  county: a.county ?? '',
  zip: a.zip ?? '',
  enteredOn: a.enteredOn ?? '',
  enteredBy: a.enteredBy ?? '',
});

const cents = (dollars: number | null) => Math.round((dollars ?? 0) * 100);
const dollars = (c: number | undefined) => (c === undefined ? null : c / 100);
const EARNED = new Set(['employment', 'self-employment']);

/**
 * The removal home's household and its deemed income on a IV-E determination (increment 160;
 * model2.json `ive-fc-ws-afdc` assistance unit). The specialist records members and incomes,
 * previews the calculation and saves it; the IV-E supervisor reads the same explanation.
 */
@Component({
  selector: 'ccwis-ive-household',
  imports: [IconComponent, FormsModule, AlertComponent, IveAssetsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './ive-household.component.html',
  styleUrl: './ive-page.component.css',
})
export class IveHouseholdComponent implements OnInit, OnChanges {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly determinationId = input.required<string>();
  readonly version = input.required<number>();
  readonly household = input<Household | null>(null);
  readonly deemedIncome = input<DeemedIncome | null>(null);
  readonly editable = input(false);
  readonly saved = output<string>();

  protected readonly result = signal<DeemedIncome | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly previewed = signal(false);
  protected month = '';
  protected recent = false;
  protected members: MemberDraft[] = [];
  protected readonly date = shortDate;
  protected readonly money = (c: number | null) =>
    c === null ? '' : (c / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });

  async ngOnInit(): Promise<void> {
    await this.codes.load(
      'afdc-member-role',
      'income-source',
      'income-frequency',
      'ive-income-verification',
      'ive-income-disregard',
      'ive-asset-type',
      'ive-income-data-source',
      'us-state',
    );
  }

  ngOnChanges(): void {
    this.result.set(this.deemedIncome());
    this.previewed.set(false);
    this.fill(this.household());
  }

  /** Increment 170: the members and incomes of the service case and the person Finance records. */
  protected prefill = () =>
    this.run(async () => {
      this.fill(await this.api.iveHouseholdPrefill(this.determinationId()));
      this.result.set(null);
    });

  private fill(h: Household | null): void {
    this.month = h?.month ?? '';
    this.recent = h?.receivedAfdcRecently ?? false;
    this.members = (h?.members ?? []).map((m) => ({
      key: m.key,
      label: m.label,
      role: m.role,
      inUnit: m.inUnit,
      fullTimeStudent: m.fullTimeStudent ?? false,
      dependentsOutsideUnit: m.dependentsOutsideUnit ?? null,
      paidOut: dollars(m.paidOutCents),
      incomes: m.incomes.map(income),
      dependentCare: (m.dependentCare ?? []).map((d) => ({
        childAge: d.childAge,
        cost: d.monthlyCostCents / 100,
      })),
      personId: m.personId ?? null,
      deemed: m.deemed ?? false,
      assets: (m.assets ?? []).map(asset),
    }));
  }

  protected addMember(): void {
    const n = this.members.length + 1;
    this.members.push({
      key: `m${Date.now().toString(36)}${n}`,
      label: '',
      role: n === 1 ? 'child' : '',
      inUnit: true,
      fullTimeStudent: false,
      dependentsOutsideUnit: null,
      paidOut: null,
      incomes: [],
      dependentCare: [],
      personId: null,
      deemed: false,
      assets: [],
    });
  }
  protected removeMember(i: number): void {
    this.members.splice(i, 1);
  }
  protected addIncome(m: MemberDraft): void {
    m.incomes.push({
      source: '',
      earned: false,
      frequency: 'monthly',
      amount: null,
      verification: '',
      disregard: '',
      startOn: '',
      endOn: '',
      note: '',
      enteredOn: '',
      enteredBy: '',
      dataSource: 'ccwis',
    });
  }
  protected sourceChanged(i: IncomeDraft): void {
    i.earned = EARNED.has(i.source);
  }
  protected addCare(m: MemberDraft): void {
    m.dependentCare.push({ childAge: null, cost: null });
  }

  private body(): Household {
    return {
      month: this.month,
      receivedAfdcRecently: this.recent,
      members: this.members.map((m) => ({
        key: m.key,
        label: m.label.trim(),
        role: m.role,
        inUnit: m.inUnit,
        fullTimeStudent: m.fullTimeStudent,
        incomes: m.incomes.map((i) => ({
          source: i.source,
          earned: i.earned,
          frequency: i.frequency,
          amountCents: cents(i.amount),
          verification: i.verification,
          disregard: i.disregard || null,
          startOn: i.startOn || null,
          endOn: i.endOn || null,
          note: i.note.trim() || null,
          enteredOn: i.enteredOn || null,
          enteredBy: i.enteredBy || null,
          dataSource: i.dataSource || null,
        })),
        assets: m.assets.map((a) => ({
          type: a.type,
          verification: a.verification,
          startOn: a.startOn || null,
          endOn: a.endOn || null,
          marketValueCents: cents(a.marketValue),
          faceValueCents: optCents(a.faceValue),
          amountOwedCents: optCents(a.amountOwed),
          disregard: a.disregard || null,
          locationName: a.locationName.trim() || null,
          note: a.note.trim() || null,
          ...assetExtra(a),
        })),
        ...(m.personId ? { personId: m.personId } : {}),
        deemed: m.deemed,
        dependentCare: m.dependentCare.map((d) => ({
          childAge: d.childAge ?? 0,
          monthlyCostCents: cents(d.cost),
        })),
        ...(m.dependentsOutsideUnit !== null ? { dependentsOutsideUnit: m.dependentsOutsideUnit } : {}),
        ...(m.paidOut !== null ? { paidOutCents: cents(m.paidOut) } : {}),
      })),
    };
  }

  protected preview = () =>
    this.run(async () => {
      this.result.set(
        (await this.api.ivePost(`${this.determinationId()}/household/preview`, this.body())) as DeemedIncome,
      );
      this.previewed.set(true);
    });

  protected save = () =>
    this.run(async () => {
      await this.api.ivePut(`${this.determinationId()}/household`, this.body(), this.version());
      this.saved.emit('Household saved. Run the determination again.');
    });

  private async run(work: () => Promise<void>): Promise<void> {
    this.problem.set(null);
    this.busy.set(true);
    try {
      await work();
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
