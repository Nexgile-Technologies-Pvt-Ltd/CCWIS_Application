import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  type OnInit,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AddressSearchComponent } from '../../shared/address-search.component';
import {
  AlertComponent,
  ConfirmDialogComponent,
  DataGridComponent,
  EmptyStateComponent,
  type GridColumn,
  IconComponent,
  shortDate,
} from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { agencyToday } from '../../core/session/session.service';
import { CodeLabels } from '../../shared/labels';
import type { CourtView, CustodyView, HearingView, PetitionView, TprPrefill } from './court-types';
import { custodianLabel, custodyNotices, custodyWarnings } from './court-custody';
import { CourtTprDialogComponent } from './court-tpr-dialog.component';
import { COURT_ORDER_CODES, CourtOrderFormComponent } from './court-order-form.component';
import { COURT_RIGHTS_CODES, CourtRightsComponent } from './court-rights.component';
import { CourtHearingsComponent } from './court-hearings.component';
import { actionColumn, COURT_SECTIONS, courtPetitionId, petitionColumns } from './court-grid';
import { CourtPetitionFormComponent } from './court-petition-form.component';
import { custodyColumns } from './court-custody-grid';

const TABLES = [
  'petition-type',
  'hearing-type',
  'order-type',
  'permanency-goal',
  'qrtp-decision',
  'custodian-type',
  ...COURT_ORDER_CODES,
  ...COURT_RIGHTS_CODES,
];

/** Increment 227 (OOH-D-12): the message the reference shows after a custody record is saved. */
export const CUSTODY_SAVED = 'Court - Legal custody saved successfully';
export const CUSTODY_DELETED = 'Court - Legal custody deleted successfully';
const DETAIL_KEYS = ['relationship', 'address', 'homePhone', 'workPhone', 'ext', 'reason'] as const;
const blankCustody = (childPersonId = '') => ({
  childPersonId,
  custodian: '',
  name: '',
  personId: '',
  fromOn: agencyToday(),
  toOn: '',
  relationship: '',
  address: '',
  homePhone: '',
  workPhone: '',
  ext: '',
  reason: '',
});

/** UI refinement 2026-11-17: a Court tab's state mark and its words. */
interface TabState {
  readonly state: 'done' | 'attention' | 'none';
  readonly text: string;
}

/** A concluded hearing with its petition, for the Court Order grid. */
interface ConcludedRow {
  readonly id: string;
  readonly hearing: HearingView;
  readonly petition: PetitionView;
}

/**
 * Court on a service case (model2.json `court`; increment 11): petitions with their hearings and
 * orders (IV-E findings), legal custody periods and parental rights.
 * Increment 241 (spec part B §B2): the sub-sections Petition Details, Hearing Details, Court Order,
 * Legal Custody and TPR on one page, with a section menu of links.
 */
@Component({
  selector: 'ccwis-court-section',
  imports: [
    AddressSearchComponent,
    FormsModule,
    AlertComponent,
    CourtOrderFormComponent,
    CourtRightsComponent,
    CourtPetitionFormComponent,
    CourtHearingsComponent,
    CourtTprDialogComponent,
    DataGridComponent,
    ConfirmDialogComponent,
    EmptyStateComponent,
    IconComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './court-section.component.html',
  styleUrl: './court-section.component.css',
})
export class CourtSectionComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly caseId = input.required<string>();
  /** Increment 266: open Legal Custody on this child (after a permanent placement exit). */
  readonly custodyFor = input<string | null>(null);
  /**
   * Increment 280 (ADP1-31, ADP1-32): the adoption planning page shows one part of the same court
   * records: `custody` (Legal custody) or `rights` (TPR); `all` is the Court tab.
   */
  readonly part = input<'all' | 'custody' | 'rights'>('all');
  /** Increment 280: the child chosen first in the Legal Custody part (the adoption's child). */
  readonly child = input<string>('');
  readonly changed = output<string>();

  protected readonly court = signal<CourtView | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly date = shortDate;
  protected readonly sections = COURT_SECTIONS;
  /**
   * UI refinement 2026-11-17: the Court parts as tabs (one part shown at a time; the others stay in
   * the page, hidden, so a half-filled form is kept when the worker switches).
   */
  protected readonly courtTab = signal<string>('court-petition');
  /**
   * Each tab's state, from what the records already say (no new rule): done when the part has records;
   * attention for the agency's own hearing alerts and for a held hearing whose order is not recorded;
   * otherwise nothing recorded yet.
   */
  protected readonly tabStatus = computed((): Record<string, TabState> => {
    const c = this.court();
    if (!c) return {};
    const none: TabState = { state: 'none', text: 'Nothing recorded yet' };
    const done = (text: string): TabState => ({ state: 'done', text });
    const attention = (text: string): TabState => ({ state: 'attention', text });
    const hearings = c.petitions.flatMap((p) => p.hearings);
    const held = this.concluded();
    const alerts = c.hearingAlerts?.length ?? 0;
    return {
      'court-petition': c.petitions.length ? done(`${c.petitions.length} recorded`) : none,
      'court-hearing': alerts
        ? attention(`${alerts} hearing alert${alerts === 1 ? '' : 's'}`)
        : hearings.length
          ? done(`${hearings.length} recorded`)
          : none,
      'court-order': held.some((r) => !r.hearing.order)
        ? attention('An order is still to be recorded')
        : held.some((r) => r.hearing.order)
          ? done('Orders recorded')
          : none,
      'court-custody': c.custody.length ? done(`${c.custody.length} recorded`) : none,
      'court-tpr': c.parentalRights.length ? done(`${c.parentalRights.length} recorded`) : none,
    };
  });

  protected pickCourtTab(id: string): void {
    this.courtTab.set(id);
  }

  /** Arrow keys, Home and End move between the Court tabs (WAI-ARIA tabs pattern). */
  protected onCourtTabKey(e: KeyboardEvent): void {
    const ids = this.sections.map((x) => x.id);
    const at = ids.indexOf(this.courtTab());
    const to =
      e.key === 'ArrowRight'
        ? (at + 1) % ids.length
        : e.key === 'ArrowLeft'
          ? (at - 1 + ids.length) % ids.length
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? ids.length - 1
              : -1;
    if (to < 0) return;
    e.preventDefault();
    this.courtTab.set(ids[to]!);
    setTimeout(() => document.getElementById(`court-tab-${ids[to]}`)?.focus());
  }

  /** Increment 241: the petition whose details are edited (Court Petition ID). */
  protected readonly editingPetition = signal<PetitionView | null>(null);
  /** Increment 241: the concluded hearing whose order is being recorded. */
  protected readonly ordering = signal<ConcludedRow | null>(null);

  // Increment 177: the legal custody fields (MAP r713-722).
  protected custody = blankCustody();
  /** Increment 227 (OOH-D-12): the custody form (Add or Edit), the record viewed, the one to delete. */
  protected readonly custodyForm = signal<'closed' | 'add' | 'edit'>('closed');
  private editing: CustodyView | null = null;
  protected readonly viewing = signal<CustodyView | null>(null);
  protected readonly deleting = signal<CustodyView | null>(null);
  protected deleteReason = '';
  private readonly deleteDialog = viewChild(ConfirmDialogComponent);
  private readonly tprDialog = viewChild(CourtTprDialogComponent);
  /** Increment 241 (OOH-14, §B2): the child whose legal custody is shown. */
  protected readonly custodyChild = signal('');
  protected readonly custodyRows = computed(() =>
    (this.court()?.custody ?? []).filter((x) => x.childPersonId === this.custodyChild()),
  );

  /** Increment 241 (§B2): the Petition Details grid. */
  protected readonly petitionColumns = computed(() =>
    petitionColumns(
      (t, k) => this.codes.label(t, k),
      this.court()?.canRecord ?? false,
      (p) => this.editPetition(p),
    ),
  );

  protected readonly concluded = computed<ConcludedRow[]>(() =>
    (this.court()?.petitions ?? []).flatMap((p) =>
      p.hearings.filter((h) => h.status === 'held').map((h) => ({ id: h.id, hearing: h, petition: p })),
    ),
  );

  protected readonly orderColumns = computed<GridColumn<ConcludedRow>[]>(() => {
    const record = this.court()?.canRecord ?? false;
    const type = (r: ConcludedRow) => this.codes.label('hearing-type', r.hearing.type);
    return [
      { key: 'petition', label: 'Court petition ID', value: (r) => courtPetitionId(r.petition) },
      { key: 'type', label: 'Hearing type', value: type },
      {
        key: 'held',
        label: 'Held on',
        value: (r) => this.date(r.hearing.heldAt ?? r.hearing.scheduledAt),
        sortValue: (r) => r.hearing.heldAt ?? r.hearing.scheduledAt,
      },
      {
        key: 'order',
        label: 'Court order',
        value: (r) =>
          r.hearing.order
            ? `${this.date(r.hearing.order.orderedOn)}: ${this.codes.label('order-type', r.hearing.order.type)}. ${this.findings(r.hearing)}`
            : 'Not recorded yet',
        // Increment 258 (look kit): an order still to record shows as a warning pill.
        pill: (r) => (r.hearing.order ? null : 'warning'),
      },
      ...(record
        ? ([
            actionColumn<ConcludedRow>('action', 'Action', {
              label: (r) => (r.hearing.order ? 'Recorded' : 'Record the order'),
              ariaLabel: (r) =>
                r.hearing.order
                  ? `Order recorded for the ${type(r).toLowerCase()} hearing`
                  : `Record the order of the ${type(r).toLowerCase()} hearing`,
              disabled: (r) => !!r.hearing.order || (r.hearing.locked ?? r.petition.locked),
              run: (r) => this.ordering.set(r),
            }),
          ] satisfies GridColumn<ConcludedRow>[])
        : []),
    ];
  });

  /** The Legal Custody grid (court-custody-grid.ts). */
  protected readonly custodyColumns = computed(() =>
    custodyColumns(this.court()?.canRecord ?? false, {
      custodyLabel: (k) => this.codes.label('custodian-type', k),
      custodianOf: (x) => this.custodianOf(x),
      date: this.date,
      view: (x) => this.view(x),
      edit: (x) => this.edit(x),
      askDelete: (x) => this.askDelete(x),
    }),
  );

  async ngOnInit(): Promise<void> {
    if (this.child()) this.custodyChild.set(this.child());
    await Promise.all([this.load(), this.codes.load(...TABLES)]);
    // Increment 266 (GAP2-31, GAP4-28): opened from a placement exit, Legal Custody shows that child.
    const child = this.custodyFor();
    if (child && this.court()?.children.some((x) => x.id === child)) {
      this.chooseCustodyChild(child);
      this.courtTab.set('court-custody');
      setTimeout(() => {
        const h = document.getElementById('court-custody');
        h?.scrollIntoView({ block: 'start' });
        h?.focus();
      });
    }
  }

  protected async load(): Promise<void> {
    try {
      this.court.set(await this.api.court<CourtView>(this.caseId()));
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected findings(h: HearingView): string {
    const o = h.order;
    if (!o) return '';
    const f = (label: string, v: boolean | null) => (v === null ? [] : [`${label}: ${v ? 'yes' : 'no'}`]);
    return [
      ...(o.outcomes ?? []).map((x) => this.codes.label('hearing-outcome', x)),
      ...f('contrary to welfare', o.contraryToWelfare),
      ...f('reasonable efforts to prevent removal', o.reasonableEffortsPrevent),
      ...f('reasonable efforts to finalise the permanency plan', o.reasonableEffortsPermanency),
      ...f('best interest', o.bestInterest),
      ...(o.permanencyGoal ? [`goal: ${this.codes.label('permanency-goal', o.permanencyGoal)}`] : []),
      ...(o.qrtpDecision ? [`QRTP ${this.codes.label('qrtp-decision', o.qrtpDecision).toLowerCase()}`] : []),
    ].join(' · ');
  }

  /** Increment 241: Edit in the petition grid opens the form with the petition (Court Petition ID). */
  protected editPetition(p: PetitionView): void {
    this.editingPetition.set(p);
    this.focus('pt-legend');
  }

  protected async petitionSaved(message: string): Promise<void> {
    this.editingPetition.set(null);
    await this.done(message);
  }

  /** Increment 267 (D12): the agency, or the person named for a custody a person holds. */
  protected custodianOf(x: CustodyView): string {
    return custodianLabel(x, this.holder(x.custodian), (k) => this.codes.label('custodian-type', k));
  }

  /** Increment 267 (D12): who holds a custody value (`court.custodian-holder`). */
  protected holder(key: string) {
    return this.court()?.custodyHolders?.[key];
  }

  /** Increment 267 (D12): an agency custody takes no person (the fields are disabled and cleared). */
  protected agencyHeld(): boolean {
    const h = this.holder(this.custody.custodian)?.holder;
    return h === 'agency' || h === 'other-agency' || h === 'none';
  }

  protected chooseCustodian(key: string): void {
    this.custody.custodian = key;
    if (this.agencyHeld()) Object.assign(this.custody, { personId: '', name: '', relationship: '' });
  }

  /** Increment 267 (D12): the custodian is named where the custody requires it. */
  protected custodianMissing(): boolean {
    const c = this.custody;
    return !!this.holder(c.custodian)?.nameRequired && !c.personId && !c.name.trim();
  }

  /** Increment 267 (D12, GAP2-32): anyone on the case but the children can hold custody. */
  protected custodianChoices(c: CourtView) {
    const kids = new Set(c.children.map((x) => x.id));
    return (c.members ?? c.parents).filter((m) => !kids.has(m.id));
  }

  protected custodyNotices() {
    const label = (k: string) => this.codes.label('custodian-type', k);
    return custodyNotices(
      this.custody,
      this.court()?.custody ?? [],
      this.editing?.id ?? null,
      label,
      this.date,
    );
  }

  protected custodyWarnings(c: CourtView) {
    const label = (k: string) => this.codes.label('custodian-type', k);
    return custodyWarnings(c, this.custodyChild(), label, this.date);
  }

  /**
   * Increment 267 (ADP1-24): after an order with TPR Granted (or Denied), the TPR detail opens for
   * each parent on the petition, pre-filled (`GET /court/orders/:id/tpr-prefill`).
   */
  protected async orderRecorded(orderId: string): Promise<void> {
    try {
      const p = await this.api.courtGet<TprPrefill>(`orders/${orderId}/tpr-prefill`);
      // UI refinement 2026-11-17 (Court tabs): the TPR detail lives in the TPR part; show that tab
      // first, then open the detail (a dialog in a hidden part cannot open).
      if (this.part() === 'all' && this.courtTab() !== 'court-tpr') {
        this.courtTab.set('court-tpr');
        await new Promise((r) => setTimeout(r));
      }
      this.tprDialog()?.open(p);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected childName(id: string): string {
    return this.court()?.children.find((x) => x.id === id)?.name ?? 'the child';
  }

  /** Increment 241 (§B2): choosing the child shows their legal custody; the open form closes. */
  protected chooseCustodyChild(id: string): void {
    this.custodyChild.set(id);
    this.viewing.set(null);
    this.closeCustodyForm();
  }

  /** Increment 227: + Add opens an empty form (increment 241: for the chosen child). */
  protected addCustody(): void {
    this.editing = null;
    this.custody = blankCustody(this.custodyChild());
    this.viewing.set(null);
    this.custodyForm.set('add');
    this.focus('lc-legend');
  }

  /** Increment 227: Edit opens the form with the record, the end date included. */
  protected edit(x: CustodyView): void {
    this.editing = x;
    const d = x.details ?? {};
    this.custody = {
      ...blankCustody(),
      childPersonId: x.childPersonId ?? '',
      custodian: x.custodian,
      name: x.custodianName ?? '',
      personId: x.custodianPersonId ?? '',
      fromOn: x.fromOn,
      toOn: x.toOn ?? '',
      ...Object.fromEntries(DETAIL_KEYS.map((k) => [k, d[k] ?? ''])),
    };
    this.viewing.set(null);
    this.custodyForm.set('edit');
    this.focus('lc-legend');
  }

  protected closeCustodyForm(): void {
    this.custodyForm.set('closed');
    this.editing = null;
  }

  protected view(x: CustodyView): void {
    this.viewing.set(x);
    this.focus('lc-view-heading');
  }

  protected closeView(): void {
    this.viewing.set(null);
  }

  /**
   * Increment 227 (OOH-D-12): choosing the custodian from the case pre-fills their relationship to
   * the child, address and phones; the worker can change each value before saving.
   */
  protected choosePerson(personId: string): void {
    this.custody.personId = personId;
    const p = this.court()?.custodianPrefill?.find((x) => x.personId === personId);
    if (!p) return;
    this.custody.address = p.address ?? '';
    this.custody.homePhone = p.homePhone ?? '';
    this.custody.workPhone = p.workPhone ?? '';
    const label = p.relationships.find((r) => r.childPersonId === this.custody.childPersonId)?.label;
    if (label) this.custody.relationship = label;
  }

  protected saveCustody = async (): Promise<void> => {
    const body = {
      childPersonId: this.custody.childPersonId,
      custodian: this.custody.custodian,
      fromOn: this.custody.fromOn,
      ...(this.custody.toOn ? { toOn: this.custody.toOn } : {}),
      ...(this.custody.name.trim() ? { custodianName: this.custody.name } : {}),
      ...(this.custody.personId ? { custodianPersonId: this.custody.personId } : {}),
      details: Object.fromEntries(
        DETAIL_KEYS.filter((k) => this.custody[k].trim()).map((k) => [k, this.custody[k].trim()]),
      ),
    };
    const editing = this.editing;
    await this.run(
      () =>
        editing
          ? this.api.courtPut(`cases/${this.caseId()}/custody/${editing.id}`, body, editing.version ?? 0)
          : this.api.courtPost(`cases/${this.caseId()}/custody`, body),
      CUSTODY_SAVED,
      () => {
        this.custody = blankCustody();
        this.closeCustodyForm();
      },
    );
  };

  /** Increment 227: Delete asks for the reason first (soft delete, audited). */
  protected askDelete(x: CustodyView): void {
    this.deleting.set(x);
    this.deleteReason = '';
    this.deleteDialog()?.open();
  }

  protected async confirmDelete(): Promise<void> {
    const x = this.deleting();
    if (!x) return;
    if (!this.deleteReason.trim()) {
      this.problem.set({
        status: 422,
        message: 'Give the reason for deleting the legal custody record, then choose Delete again.',
        details: [],
        reference: '',
      });
      return;
    }
    await this.run(
      () =>
        this.api.courtDelete(
          `cases/${this.caseId()}/custody/${x.id}`,
          this.deleteReason.trim(),
          x.version ?? 0,
        ),
      CUSTODY_DELETED,
      () => {
        this.deleting.set(null);
        if (this.viewing()?.id === x.id) this.viewing.set(null);
        if (this.editing?.id === x.id) this.closeCustodyForm();
      },
    );
  }

  private focus(id: string): void {
    setTimeout(() => document.getElementById(id)?.focus());
  }

  /** A child form saved: reload the record and show its message. */
  protected async done(message: string): Promise<void> {
    this.ordering.set(null);
    await this.load();
    this.changed.emit(message);
  }

  private async run(call: () => Promise<unknown>, message: string, after?: () => void): Promise<void> {
    this.problem.set(null);
    this.busy.set(true);
    try {
      await call();
      after?.();
      await this.load();
      this.changed.emit(message);
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
