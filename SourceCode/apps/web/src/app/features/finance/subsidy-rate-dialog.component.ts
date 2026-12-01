import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  computed,
  type ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlertComponent, IconComponent, shortDate } from '@ccwis/design/angular';
import { type ApiProblem, toProblem } from '../../core/api/api';
import {
  type SubsidyRateBody,
  SubsidyRateApi,
  type SubsidyRatePeriod,
  type SubsidyRatesView,
} from '../../core/api/subsidy-rate-api';
import { CodeLabels } from '../../shared/labels';
import { dailyCents, defaultEnd, PROGRAM_WORDS, parseDollars, rateStatus, usd } from './subsidy-rate-ui';

type YesNo = '' | 'yes' | 'no';
interface Draft {
  providerRefId: string;
  rateType: string;
  transactionOn: string;
  beginOn: string;
  endOn: string;
  amount: string;
  negotiatedOn: string;
  stateOfficeApproved: YesNo;
  stateOfficeApprovedOn: string;
  specialNeeds: YesNo;
  specialNeedsBasis: string;
  relationship: string;
  notes: string;
}

const yesNo = (v: boolean | null): YesNo => (v === null ? '' : v ? 'yes' : 'no');
const fromYesNo = (v: YesNo): boolean | null => (v === '' ? null : v === 'yes');

/**
 * Increment 275 (GAP3-11, ADP3-36): "Add subsidy review/rates". Guardianship: rate type, rate begin
 * and end dates, the approval date (set by the supervisor's decision), the negotiated monthly amount,
 * the negotiated date and notes. Adoption: transaction date, start and end dates, monthly payment
 * amount, state office approval and its date (needed above the foster care rate, Q10), special needs
 * and their primary basis, the adoptive parents with their provider IDs, the family's relationship to
 * the child and a note. The begin defaults to the agreement start or the day after the previous
 * period and the end to 1 year − 1 day; the daily rate (Q9) is shown as the amount is typed. Save
 * keeps it Incomplete; "Save and send for approval" sends it to the case supervisor.
 */
@Component({
  selector: 'ccwis-subsidy-rate-dialog',
  imports: [FormsModule, AlertComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './subsidy-rate-dialog.component.html',
  styleUrl: './subsidy-rate-dialog.component.css',
})
export class SubsidyRateDialogComponent {
  private readonly api = inject(SubsidyRateApi);
  private readonly cdr = inject(ChangeDetectorRef);
  protected readonly codes = inject(CodeLabels);
  readonly view = input.required<SubsidyRatesView>();
  /** A period was saved or sent: the message to confirm it with. */
  readonly saved = output<string>();
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  protected readonly period = signal<SubsidyRatePeriod | null>(null);
  protected readonly readOnly = signal(false);
  protected readonly busy = signal(false);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly amountCents = signal<number | null>(null);
  protected draft: Draft = this.empty();
  protected readonly date = shortDate;
  protected readonly usd = usd;
  protected readonly words = computed(() => PROGRAM_WORDS[this.view().program]);
  protected readonly adoption = computed(() => this.view().program === 'adoption');
  protected readonly statusText = computed(() => {
    const p = this.period();
    return p ? rateStatus(p).text : 'New';
  });
  protected readonly daily = computed(() => {
    const cents = this.amountCents();
    const p = this.view().parameters;
    return cents && p ? usd(dailyCents(cents, p)) : null;
  });
  /** Q10: the amount is above the cap (adoption: the state office approval is needed). */
  protected readonly aboveCap = computed(() => {
    const cap = this.view().cap?.capCents ?? null;
    const cents = this.amountCents();
    return cap !== null && cents !== null && cents > cap;
  });

  open(period: SubsidyRatePeriod | null, readOnly = false): void {
    void this.codes.load('subsidy-rate-type', 'subsidy-special-needs-basis');
    this.problem.set(null);
    this.period.set(period);
    this.readOnly.set(readOnly);
    this.draft = period ? this.fromPeriod(period) : this.empty();
    this.amountCents.set(parseDollars(this.draft.amount));
    // Increment 287 (found by the adoption live walk): the parent calls open(); with OnPush nothing
    // else may mark this dialog dirty, and the fields kept showing the empty draft of the field
    // initialiser while the new draft (start = agreement start, end one year less a day) was sent.
    this.cdr.markForCheck();
    this.dialog().nativeElement.showModal();
  }

  protected close(): void {
    this.dialog().nativeElement.close();
  }

  protected amountChanged(text: string): void {
    this.draft.amount = text;
    this.amountCents.set(parseDollars(text));
  }

  /** The end follows the begin (1 year − 1 day), as in the video. */
  protected beginChanged(begin: string): void {
    this.draft.beginOn = begin;
    const p = this.view().parameters;
    if (p && begin) this.draft.endOn = defaultEnd(begin, p);
  }

  protected async save(send: boolean): Promise<void> {
    const cents = parseDollars(this.draft.amount);
    if (cents === null || cents <= 0) {
      this.problem.set({
        status: 422,
        message: `Enter the ${this.words().amount.toLowerCase()} in dollars.`,
        details: [],
        reference: '',
      });
      return;
    }
    this.problem.set(null);
    this.busy.set(true);
    try {
      const body = this.body(cents);
      const current = this.period();
      const row = current
        ? await this.api.update(current.id, body, current.version)
        : await this.api.create(this.view().agreement!.id, body);
      if (send) await this.api.submit(row.id, row.version);
      this.close();
      this.saved.emit(send ? 'Rate submitted for supervisor approval.' : 'Subsidy rate saved.');
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }

  private body(monthlyCents: number): SubsidyRateBody {
    const d = this.draft;
    const adoption = this.adoption();
    const office = adoption ? fromYesNo(d.stateOfficeApproved) : null;
    const needs = adoption ? fromYesNo(d.specialNeeds) : null;
    return {
      providerRefId: d.providerRefId || null,
      rateType: d.rateType || null,
      transactionOn: d.transactionOn || null,
      beginOn: d.beginOn,
      endOn: d.endOn,
      monthlyCents,
      negotiatedOn: adoption ? null : d.negotiatedOn || null,
      stateOfficeApproved: office,
      stateOfficeApprovedOn: office ? d.stateOfficeApprovedOn || null : null,
      specialNeeds: needs,
      specialNeedsBasis: needs ? d.specialNeedsBasis || null : null,
      relationship: adoption ? d.relationship.trim() || null : null,
      notes: d.notes.trim() || null,
    };
  }

  private empty(): Draft {
    const v = this.viewOrNull();
    return {
      providerRefId: v?.agreement?.providers[0]?.id ?? '',
      rateType: '',
      transactionOn: v?.defaults?.transactionOn ?? '',
      beginOn: v?.defaults?.beginOn ?? '',
      endOn: v?.defaults?.endOn ?? '',
      amount: '',
      negotiatedOn: '',
      stateOfficeApproved: '',
      stateOfficeApprovedOn: '',
      specialNeeds: '',
      specialNeedsBasis: '',
      relationship: '',
      notes: '',
    };
  }

  private fromPeriod(p: SubsidyRatePeriod): Draft {
    return {
      providerRefId: p.provider?.id ?? '',
      rateType: p.rateType ?? '',
      transactionOn: p.transactionOn ?? '',
      beginOn: p.beginOn,
      endOn: p.endOn,
      amount: (p.monthlyCents / 100).toFixed(2),
      negotiatedOn: p.negotiatedOn ?? '',
      stateOfficeApproved: yesNo(p.stateOfficeApproved),
      stateOfficeApprovedOn: p.stateOfficeApprovedOn ?? '',
      specialNeeds: yesNo(p.specialNeeds),
      specialNeedsBasis: p.specialNeedsBasis ?? '',
      relationship: p.relationship ?? '',
      notes: p.notes ?? '',
    };
  }

  /** The view, before the input is first set (the field initialiser runs first). */
  private viewOrNull(): SubsidyRatesView | null {
    try {
      return this.view();
    } catch {
      return null;
    }
  }
}
