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
import { AddressSearchComponent } from '../../shared/address-search.component';
import { AlertComponent, IconComponent } from '@ccwis/design/angular';
import {
  CcwisApi,
  type RemovalChildCard,
  type RemovalView,
  type ServiceCaseView,
} from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels, personName } from '../../shared/labels';
import { namesText } from './removal-workspace';
import { RemovalAuditLogComponent } from './removal-audit-log.component';
import { RemovalDisabilityBandComponent } from './removal-disability-band.component';
import {
  blankForm,
  formFromRemoval,
  type MissingField,
  missingFields,
  reasonAsked,
  REMOVAL_SUB_TABS,
  removalBody,
  type RemovalFormModel,
  type RemovalSubTab,
  withDefaultAnswers,
} from './removal-form-model';

/** The removal code tables the form reads (increment 176 adds the CJAMS ones, 242 the B4 ones). */
export const REMOVAL_FORM_CODES = [
  'removal-manner',
  'removal-environment',
  'removal-reason',
  'caretaker-structure',
  'legal-custody',
  'placement-on-entry',
  'removal-factor',
  'reasonable-efforts',
  'afcars-condition',
  'disability-hygiene',
  'disability-special-needs',
  'shelter-completed-by',
  // Increment 242 (B4).
  'no-efforts-reason',
  'disability-diagnosed',
  'removal-form-text',
] as const;

/** Increment 228: some ticked children were saved before one failed. */
class PartlySaved extends Error {
  constructor(
    readonly ids: string[],
    message: string,
  ) {
    super(message);
  }
}

/**
 * Increment 176: the CJAMS Child Removal form. Increment 228 (OOH-D-13, OOH-16, OOH-17): one record
 * per ticked child, the removal type as a radio group with Judicial determination pre-selected, and
 * SEND FOR APPROVAL beside SAVE AS DRAFT (it saves, then the section shows the Removal Start Date
 * Checklist pop-up).
 *
 * Increment 242 (spec part B, B4; OOH-18 to OOH-22): the form matches B4.
 * - Sub-sections Removal / Shelter Authorization / Audit Log (WAI-ARIA tabs).
 * - Removal: type, date and time, Environment at Removal, Family Structure, "Where is the child
 *   going to be placed on entry?*"; Circumstances At Removal with the instruction, each row a
 *   Does not Apply / Applies toggle defaulting to Does not Apply; Child Removed From (the primary
 *   caregiver's address filled from their person card, Address of Primary Caregiver*, Address
 *   Verified*, the same-address question whose No asks the physical address, the secondary
 *   caregiver and address); Factors at Removal (text); "Reasonable efforts made to prevent child
 *   removal*" (multi-select) and, when a chosen answer asks it (`effortsAskingReason`, the server's
 *   decision table), "Reason for not making reasonable efforts*"; Narrative*; the Disability
 *   Details band (its own component and Save).
 * - Legal custody is no longer asked: the server reads it from the Court record.
 * - SAVE AS DRAFT and SEND FOR APPROVAL are always available; a missing required field shows
 *   "Please fill required field" (code table `removal-form-text`) with a link to each field.
 */
@Component({
  selector: 'ccwis-removal-form',
  imports: [
    AddressSearchComponent,
    FormsModule,
    AlertComponent,
    IconComponent,
    RemovalAuditLogComponent,
    RemovalDisabilityBandComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './removal-form.component.html',
  styleUrl: './removals-section.component.css',
})
export class RemovalFormComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly case = input.required<ServiceCaseView>();
  /** The removal being changed; empty for a new one. */
  readonly removal = input<RemovalView | null>(null);
  /** Increment 228: the children ticked on the cards (a new removal; one record per child). */
  readonly childIds = input<readonly string[]>([]);
  /** Increment 242: the child cards (whether each chosen child has an unsafe safety decision). */
  readonly cards = input<readonly RemovalChildCard[]>([]);
  readonly saved = output<string>();
  /** Increment 228: saved, then Send for approval was chosen: the removals to check and send. */
  readonly sendRequested = output<{ ids: string[]; message: string }>();
  readonly cancelled = output<void>();

  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly name = personName;
  protected readonly subTabs = REMOVAL_SUB_TABS;
  protected readonly sub = signal<RemovalSubTab>('removal');
  /** Increment 242: the required fields still empty, shown after SAVE or SEND was chosen. */
  protected readonly missing = signal<readonly MissingField[]>([]);
  protected form: RemovalFormModel = blankForm();
  private loadedFor: string | null | undefined;
  /** Increment 242 (B4): each person's address from their person card (persons section). */
  private readonly addresses = signal<ReadonlyMap<string, string>>(new Map());

  protected readonly children = computed(() => this.case().members.filter((m) => m.roles.includes('child')));
  protected readonly adults = computed(() => this.case().members.filter((m) => !m.roles.includes('child')));
  /** Increment 228: the children this form saves for: the removal's child, or the ticked ones. */
  protected readonly chosen = computed(() => {
    const r = this.removal();
    const ids = r ? [r.childPersonId] : this.childIds();
    return this.children().filter((m) => ids.includes(m.personId));
  });
  protected readonly chosenIds = computed(() => this.chosen().map((m) => m.personId));
  protected readonly chosenNames = computed(() => namesText(this.chosen().map((m) => personName(m.person))));
  protected readonly asking = computed(() => this.case().effortsAskingReason ?? []);
  /** The reason there is no unsafe decision is asked only for a chosen child without one. */
  protected readonly needsNoUnsafeReason = computed(() =>
    this.chosen().some(
      (m) => !this.cards().find((c) => c.personId === m.personId)?.safetyRecommendation?.unsafe,
    ),
  );

  async ngOnInit(): Promise<void> {
    try {
      const section = await this.api.personsSection('casework', this.case().id);
      this.addresses.set(
        new Map(section.cards.filter((c) => !!c.address).map((c) => [c.personId, c.address as string])),
      );
    } catch {
      // The addresses are a convenience: the worker types them when the cards cannot be read.
    }
  }

  /** The form for the removal given, filled once per removal; every circumstance defaults. */
  protected model(): RemovalFormModel {
    const r = this.removal();
    if (this.loadedFor !== (r?.id ?? null)) {
      this.loadedFor = r?.id ?? null;
      this.form = r ? formFromRemoval(r, (k) => this.codes.label('removal-factor', k)) : blankForm();
      this.missing.set([]);
    }
    const keys = this.codes.options('removal-reason').map((o) => o.key);
    if (keys.some((k) => !this.form.answers[k]))
      this.form.answers = withDefaultAnswers(keys, this.form.answers);
    return this.form;
  }

  protected text(key: string): string {
    return this.codes.label('removal-form-text', key);
  }

  protected reasonShown(): boolean {
    return reasonAsked(this.form.made, this.asking());
  }

  protected isMade(key: string): boolean {
    return this.form.made.includes(key);
  }

  protected toggleMade(key: string, on: boolean): void {
    const made = this.form.made.filter((k) => k !== key);
    this.form.made = on ? [...made, key] : made;
    if (!this.reasonShown()) this.form.reasonNotMade = '';
  }

  /** B4: the caregiver's address comes from their person card. */
  protected caregiverChosen(which: 'primary' | 'secondary', personId: string): void {
    const address = this.addresses().get(personId);
    if (which === 'primary') {
      this.form.primaryCaregiverPersonId = personId;
      if (address) this.form.primaryAddress = address;
    } else {
      this.form.secondaryCaregiverPersonId = personId;
      if (address) this.form.secondaryAddress = address;
    }
  }

  protected invalid(id: string): true | null {
    return this.missing().some((m) => m.id === id) ? true : null;
  }

  /** WAI-ARIA tabs: arrow keys move and select, Home and End go to the ends. */
  protected onSubKey(event: KeyboardEvent): void {
    const keys = ['ArrowRight', 'ArrowLeft', 'Home', 'End'];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const at = REMOVAL_SUB_TABS.findIndex(([k]) => k === this.sub());
    const n = REMOVAL_SUB_TABS.length;
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? n - 1
          : (at + (event.key === 'ArrowRight' ? 1 : -1) + n) % n;
    const key = REMOVAL_SUB_TABS[next]![0];
    this.sub.set(key);
    setTimeout(() => document.getElementById(`rf-sub-${key}`)?.focus());
  }

  /** A link in "Please fill required field": open its sub-section and focus the field. */
  protected goTo(m: MissingField, event: Event): void {
    event.preventDefault();
    this.sub.set(m.tab);
    setTimeout(() => document.getElementById(m.id)?.focus());
  }

  protected save = (send = false) => {
    const missing = missingFields(this.form, {
      childCount: this.chosen().length,
      asking: this.asking(),
      conditionKeys: this.codes.options('afcars-condition').map((o) => o.key),
      needsNoUnsafeReason: this.needsNoUnsafeReason(),
    });
    this.missing.set(missing);
    if (missing.length) {
      this.problem.set(null);
      setTimeout(() => document.getElementById('rf-missing')?.focus());
      return Promise.resolve();
    }
    return this.run(send, () => this.persist());
  };

  protected cancel(): void {
    this.loadedFor = undefined;
    this.cancelled.emit();
  }

  private async persist(): Promise<{ ids: string[]; message: string }> {
    const body = removalBody(this.form, this.asking());
    const r = this.removal();
    // Increment 132 (F4 phase 1): the version the worker opened, sent as If-Match.
    if (r) {
      await this.api.caseworkPut(`removals/${r.id}`, { ...body, childPersonId: r.childPersonId }, r.version);
      this.loadedFor = undefined;
      return { ids: [r.id], message: 'Removal updated.' };
    }
    // Increment 228 (OOH-D-13): one removal per ticked child, with the same answers.
    const ids: string[] = [];
    const done: string[] = [];
    for (const m of this.chosen()) {
      try {
        const created = await this.api.casework<{ id: string }>(`cases/${this.case().id}/removals`, {
          ...body,
          childPersonId: m.personId,
        });
        ids.push(created.id);
        done.push(personName(m.person));
      } catch (err) {
        if (!ids.length) throw err;
        throw new PartlySaved(
          ids,
          `Removal saved as a draft for ${namesText(done)}. Not saved for ${personName(m.person)}: ${toProblem(err).message}`,
        );
      }
    }
    this.loadedFor = undefined;
    return {
      ids,
      message:
        ids.length > 1
          ? `Removal saved as a draft for ${namesText(done)}, one record per child. Change each one if needed, then send it for approval.`
          : 'Removal saved as a draft. Send it for approval when ready.',
    };
  }

  private async run(send: boolean, work: () => Promise<{ ids: string[]; message: string }>): Promise<void> {
    this.problem.set(null);
    this.busy.set(true);
    try {
      const out = await work();
      if (send) this.sendRequested.emit(out);
      else this.saved.emit(out.message);
    } catch (err) {
      if (err instanceof PartlySaved) {
        // Some children were saved before one failed: say so, and reload to show them.
        this.problem.set({ status: 0, message: err.message, details: [], reference: '' });
        this.saved.emit(err.message);
      } else this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
