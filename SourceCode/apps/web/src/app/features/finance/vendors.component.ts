import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, type OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AddressSearchComponent } from '../../shared/address-search.component';
import {
  AlertComponent,
  DashboardGridComponent,
  IconComponent,
  KpiRowComponent,
  KpiTilesComponent,
  PageHeaderComponent,
  StatusChipComponent,
  statusTiles,
  tileRows,
  type KpiRowTile,
} from '@ccwis/design/angular';
import { alertWhen, count, jumpTo, tileSlices } from './finance-look';
import { ListRailComponent } from './list-rail.component';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { SessionService } from '../../core/session/session.service';
import { CodeLabels, statusOf } from '../../shared/labels';

interface Vendor {
  id: string;
  legalName: string;
  tinType: string;
  tinMasked: string;
  address: string;
  remittance: string | null;
  vendorNumber: string | null;
  status: string;
  inactiveReason: string | null;
  providerName: string | null;
  /** Increment 186 (FIN-VEN-9): the payee's 1099 defaults. */
  reportable1099: boolean;
  type1099: string;
  /** Increment 187 (FIN-VEN-7): code table `provider-category`. */
  categories: string[];
}

/** The keys ticked in a checkbox map. */
const chosen = (m: Record<string, boolean>) => Object.keys(m).filter((k) => m[k]);

const STATUS: Record<string, string> = {
  draft: 'Being registered',
  submitted: 'Waiting for the fiscal supervisor',
  'pending-number': 'Waiting for the statewide vendor number',
  active: 'Active',
  inactive: 'Inactive',
};

/**
 * The vendor register (increment 71; D-4 to D-6): register a vendor (the tax id is encrypted and
 * shown masked), send it to the fiscal supervisor, record the statewide vendor number, deactivate or
 * reactivate; staff with the reveal permission can show the full tax id (audited).
 */
@Component({
  selector: 'ccwis-vendors',
  imports: [
    AddressSearchComponent,
    IconComponent,
    FormsModule,
    AlertComponent,
    DashboardGridComponent,
    KpiRowComponent,
    ListRailComponent,
    PageHeaderComponent,
    StatusChipComponent,
    KpiTilesComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './vendors.component.html',
  styleUrl: './finance.css',
})
export class VendorsComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly session = inject(SessionService);
  protected readonly codes = inject(CodeLabels);
  protected readonly vendors = signal<Vendor[]>([]);
  /** Increment 83: KPI tiles by status; choosing one narrows the list below. */
  protected readonly tiles = statusTiles<Vendor>(STATUS, {
    active: 'success',
    inactive: 'neutral',
    'pending-number': 'warning',
  });
  protected readonly chosen = signal<string | null>(null);
  protected readonly shownVendors = computed(() => tileRows(this.vendors(), this.tiles, this.chosen()));
  /** Increment 259 (look kit): the list loaded, so its figures are real (not zeros after a failure). */
  protected readonly listed = signal(false);
  /** Increment 259: figures over the register (counts only; no tax id or amount). */
  protected readonly figures = computed((): KpiRowTile[] => {
    const v = this.vendors();
    return [
      { key: 'all', label: 'Vendors', value: v.length, tone: 'neutral', icon: 'store' },
      {
        key: 'active',
        label: 'Active vendors',
        value: v.filter((x) => x.status === 'active').length,
        tone: 'success',
        icon: 'check_circle',
      },
      {
        key: 'linked',
        label: 'Linked to a placement provider',
        value: v.filter((x) => x.providerName).length,
        tone: 'info',
        icon: 'link',
      },
      {
        key: '1099',
        label: '1099 reportable vendors',
        value: v.filter((x) => x.reportable1099).length,
        tone: 'neutral',
        icon: 'file_present',
      },
    ];
  });
  protected readonly slices = computed(() => tileSlices(this.vendors(), this.tiles));
  /** Vendors the finance worker moves on: drafts to send, and numbers to record. */
  protected readonly alerts = computed(() => {
    if (!this.canUse()) return [];
    const n = (s: string) => this.vendors().filter((x) => x.status === s).length;
    return [
      ...alertWhen(
        n('draft'),
        'draft',
        'Vendors to send',
        (k) => `${count(k, 'vendor')} registered but not sent to the fiscal supervisor.`,
      ),
      ...alertWhen(
        n('pending-number'),
        'pending-number',
        'Vendor numbers to record',
        (k) => `${count(k, 'vendor')} waiting for the statewide vendor number.`,
      ),
    ];
  });
  private readonly doc = inject(DOCUMENT);
  /** A rail alert shows those vendors and moves to the first. */
  protected jump(status: string): void {
    this.chosen.set(status);
    const v = this.vendors().find((x) => x.status === status);
    if (v) setTimeout(() => jumpTo(this.doc, 'vn-' + v.id));
  }
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly notice = signal('');
  protected readonly busy = signal(false);
  protected readonly revealed = signal<Record<string, string>>({});
  protected readonly statusOf = statusOf;
  protected readonly label = (s: string) => STATUS[s] ?? s;
  protected readonly canUse = computed(() => this.session.can('finance.vendor.use', 'use'));
  protected readonly canReveal = computed(() => this.session.can('finance.vendor.tin-reveal', 'use'));
  protected draft = this.empty();
  /** Increment 77 (D-4): placement providers a vendor can be linked to. */
  protected readonly providers = signal<{ id: string; name: string }[]>([]);
  protected numbers: Record<string, string> = {};
  protected reasons: Record<string, string> = {};
  protected needsReason = false;

  private empty() {
    return {
      legalName: '',
      tinType: 'ein',
      tin: '',
      address: '',
      remittance: '',
      duplicateReason: '',
      providerRefId: '',
      reportable1099: false,
      type1099: '',
      categories: {} as Record<string, boolean>,
    };
  }

  async ngOnInit(): Promise<void> {
    try {
      await this.codes.load('vendor-tin-type', 'form-1099-type', 'provider-category');
    } catch (err) {
      this.problem.set(toProblem(err));
    }
    await this.load();
  }

  private async load(): Promise<void> {
    try {
      this.vendors.set(await this.api.financeGet<Vendor[]>('vendors'));
      this.listed.set(true);
      if (this.canUse())
        this.providers.set(await this.api.financeGet<{ id: string; name: string }[]>('vendors/providers'));
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected register = () =>
    this.run(async () => {
      const d = this.draft;
      await this.api.financePost('vendors', {
        legalName: d.legalName,
        tinType: d.tinType,
        tin: d.tin,
        address: d.address,
        ...(d.remittance.trim() ? { remittance: d.remittance } : {}),
        ...(d.duplicateReason.trim() ? { duplicateReason: d.duplicateReason } : {}),
        ...(d.providerRefId ? { providerRefId: d.providerRefId } : {}),
        reportable1099: d.reportable1099,
        ...(d.reportable1099 && d.type1099 ? { type1099: d.type1099 } : {}),
        categories: chosen(d.categories),
      });
      this.draft = this.empty();
      this.needsReason = false;
      return 'Vendor registered.';
    });

  /** Increment 186 (FIN-VEN-9): change the payee's 1099 defaults. */
  protected forms1099: Record<string, { reportable1099: boolean; type1099: string }> = {};
  protected form1099For(v: Vendor) {
    return (this.forms1099[v.id] ??= {
      reportable1099: v.reportable1099,
      type1099: v.reportable1099 ? v.type1099 : '',
    });
  }
  protected save1099 = (v: Vendor) =>
    this.run(async () => {
      const f = this.form1099For(v);
      await this.api.financePost(`vendors/${v.id}/form-1099`, {
        reportable1099: f.reportable1099,
        ...(f.reportable1099 && f.type1099 ? { type1099: f.type1099 } : {}),
      });
      delete this.forms1099[v.id];
      return '1099 defaults saved.';
    });

  /** Increment 187 (FIN-VEN-7): change the vendor's provider categories. */
  protected categoryForms: Record<string, Record<string, boolean>> = {};
  protected categoriesFor(v: Vendor): Record<string, boolean> {
    return (this.categoryForms[v.id] ??= Object.fromEntries((v.categories ?? []).map((c) => [c, true])));
  }
  protected categoryLabels(v: Vendor): string {
    const list = (v.categories ?? []).map((c) => this.codes.label('provider-category', c));
    return list.length ? list.join(', ') : 'Not recorded';
  }
  protected saveCategories = (v: Vendor) =>
    this.run(async () => {
      await this.api.financePost(`vendors/${v.id}/categories`, {
        categories: chosen(this.categoriesFor(v)),
      });
      delete this.categoryForms[v.id];
      return 'Provider categories saved.';
    });

  protected submit = (v: Vendor) =>
    this.run(async () => {
      await this.api.financePost(`vendors/${v.id}/transitions/submit`);
      return 'Vendor sent to the fiscal supervisor.';
    });

  protected recordNumber = (v: Vendor) =>
    this.run(async () => {
      await this.api.financePost(`vendors/${v.id}/vendor-number`, { vendorNumber: this.numbers[v.id] ?? '' });
      return `${v.legalName} is active.`;
    });

  protected setActive = (v: Vendor, active: boolean) =>
    this.run(async () => {
      await this.api.financePost(`vendors/${v.id}/transitions/${active ? 'reactivate' : 'deactivate'}`, {
        ...(active ? {} : { reason: this.reasons[v.id] ?? '' }),
      });
      return `${v.legalName} is ${active ? 'active' : 'inactive'}.`;
    });

  protected reveal = async (v: Vendor) => {
    this.problem.set(null);
    try {
      const r = (await this.api.financePost(`vendors/${v.id}/tin/reveal`)) as { tin: string };
      this.revealed.update((m) => ({ ...m, [v.id]: r.tin }));
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  };

  private async run(work: () => Promise<string>): Promise<void> {
    this.problem.set(null);
    this.notice.set('');
    this.busy.set(true);
    try {
      this.notice.set(await work());
      await this.load();
    } catch (err) {
      const p = toProblem(err);
      this.needsReason = p.details.some((d) => d.code === 'POSSIBLE_DUPLICATE');
      this.problem.set(p);
    } finally {
      this.busy.set(false);
    }
  }
}
