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
import { AlertComponent, IconComponent } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels } from '../../shared/labels';
import type { HearingView } from './court-types';

/** A `datetime-local` value in the browser's time zone. */
function local(ms: number): string {
  const d = new Date(ms);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
const toIso = (local: string) => (local ? new Date(local).toISOString() : undefined);

/** Increment 241 (spec part B §B2): the message after Add hearing and Update. */
export const HEARING_SAVED = 'Hearing details saved successfully';

/**
 * Increment 177: the Update Hearing form (MAP r651-670; S-ADP r55-58), with the hearing details and
 * "Is there another court hearing scheduled?", which schedules the next hearing.
 * Increment 184 (ADP-10, GAP-12): the multi-select Hearing Type (MAP r656), the scheduled type first.
 * Increment 241 (OOH-13; spec part B §B2 Update hearing): Hearing Type required; Hearing Status
 * Scheduled / Concluded / Continued / Cancelled (Q-A9; Scheduled saves the details only); "No
 * further involvement with court" per client; "Is there another court hearing Scheduled?" Yes / No,
 * Yes requiring the Next Hearing Date and Type; CANCEL / UPDATE.
 */
@Component({
  selector: 'ccwis-hearing-outcome',
  imports: [FormsModule, AlertComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './hearing-outcome.component.html',
  styleUrl: './court-section.component.css',
})
export class HearingOutcomeComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly hearing = input.required<HearingView>();
  /** Increment 241: the clients named on the hearing's petition (child first). */
  readonly clients = input<readonly { id: string; name: string }[]>([]);
  readonly saved = output<string>();
  readonly cancelled = output<void>();

  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected f = {
    status: 'held',
    at: '',
    judge: '',
    magistrate: '',
    reason: '',
    to: '',
    noticeSentOn: '',
    annualNoticeOn: '',
    changeOfPermanency: false,
    changeOfPermanencyFtdm: false,
    state: '',
    county: '',
    exceptionAppealFiled: false,
    another: '' as '' | 'yes' | 'no',
    nextOn: '',
    nextTime: '',
    nextType: '',
    notes: '',
  };
  /** Increment 184: the hearing types chosen (MAP r656 "Hearing Type", multi-select). */
  protected types: Record<string, boolean> = {};
  /** Increment 241: the clients with no further involvement with the court. */
  protected noFurther: Record<string, boolean> = {};

  ngOnInit(): void {
    const h = this.hearing();
    const d = h.details ?? {};
    this.types = Object.fromEntries(
      (d.hearingTypes?.length ? d.hearingTypes : [h.type]).map((t) => [t, true]),
    );
    this.noFurther = Object.fromEntries((d.noFurtherInvolvementPersonIds ?? []).map((p) => [p, true]));
    // Increment 185 (ADP-10 follow-up): Held on starts at the scheduled time (the day the hearing
    // was held, not the day it is recorded), or now when that is still ahead.
    const now = Date.now();
    const at = Date.parse(h.scheduledAt) || now;
    this.f.at = local(Math.min(at, now));
    // Increment 241: a hearing still ahead is updated as Scheduled; one that is due, as Concluded.
    this.f.status = at > now ? 'scheduled' : 'held';
    this.f.notes = h.note ?? '';
    this.f.judge = h.judge ?? '';
    Object.assign(this.f, {
      magistrate: d.magistrate ?? '',
      noticeSentOn: d.noticeSentOn ?? '',
      annualNoticeOn: d.annualNoticeOn ?? '',
      changeOfPermanency: d.changeOfPermanency ?? false,
      changeOfPermanencyFtdm: d.changeOfPermanencyFtdm ?? false,
      state: d.state ?? '',
      county: d.county ?? '',
      exceptionAppealFiled: d.exceptionAppealFiled ?? false,
    });
  }

  protected chosenTypes(): string[] {
    return Object.keys(this.types).filter((k) => this.types[k]);
  }

  protected complete(): boolean {
    const f = this.f;
    if (!this.chosenTypes().length) return false;
    if (f.status === 'scheduled') return true;
    if (f.status === 'held') return !!f.at && (f.another !== 'yes' || (!!f.nextOn && !!f.nextType));
    return !!f.reason.trim();
  }

  /** The next hearing: its date, and its time (the time of this hearing when none is given). */
  private nextAt(): string | undefined {
    const time = this.f.nextTime || local(Date.parse(this.hearing().scheduledAt) || Date.now()).slice(11, 16);
    return toIso(`${this.f.nextOn}T${time}`);
  }

  protected save = async () => {
    const f = this.f;
    const held = f.status === 'held';
    this.problem.set(null);
    this.busy.set(true);
    try {
      await this.api.courtPost(`hearings/${this.hearing().id}/outcome`, {
        status: f.status,
        ...(held ? { heldAt: toIso(f.at) } : {}),
        ...(f.judge.trim() ? { judge: f.judge } : {}),
        ...(f.reason.trim() && !held && f.status !== 'scheduled' ? { continuanceReason: f.reason } : {}),
        ...(f.status === 'continued' && f.to ? { continuedTo: toIso(f.to) } : {}),
        ...(f.notes.trim() ? { note: f.notes } : {}),
        details: {
          hearingTypes: this.chosenTypes(),
          ...(f.magistrate.trim() ? { magistrate: f.magistrate } : {}),
          ...(f.noticeSentOn ? { noticeSentOn: f.noticeSentOn } : {}),
          ...(f.annualNoticeOn ? { annualNoticeOn: f.annualNoticeOn } : {}),
          ...(f.state.trim() ? { state: f.state.toUpperCase() } : {}),
          ...(f.county.trim() ? { county: f.county } : {}),
          changeOfPermanency: f.changeOfPermanency,
          changeOfPermanencyFtdm: f.changeOfPermanency && f.changeOfPermanencyFtdm,
          noFurtherInvolvementPersonIds: this.clients()
            .map((c) => c.id)
            .filter((id) => this.noFurther[id]),
          exceptionAppealFiled: f.exceptionAppealFiled,
        },
        ...(held && f.another ? { anotherHearing: f.another } : {}),
        ...(held && f.another === 'yes'
          ? { nextHearing: { scheduledAt: this.nextAt(), type: f.nextType } }
          : {}),
      });
      this.saved.emit(HEARING_SAVED);
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  };
}
