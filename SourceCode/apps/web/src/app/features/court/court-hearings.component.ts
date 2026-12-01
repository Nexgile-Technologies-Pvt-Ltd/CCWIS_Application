import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  AlertComponent,
  DataGridComponent,
  EmptyStateComponent,
  type GridColumn,
  IconComponent,
  type PriorityAlert,
  PriorityAlertsComponent,
  shortDate,
} from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels } from '../../shared/labels';
import { CourtCaseDialogComponent } from './court-case-dialog.component';
import type { CourtView, HearingView, PetitionView } from './court-types';
import { HEARING_SAVED, HearingOutcomeComponent } from './hearing-outcome.component';
import {
  courtPetitionId,
  dateAndTime,
  HEARING_STATUS,
  hearingAlerts,
  hearingTone,
  petitionClients,
} from './court-grid';

/** A row of the hearing grid: the hearing and its petition. */
export interface HearingRow {
  readonly id: string;
  readonly hearing: HearingView;
  readonly petition: PetitionView;
}

const today = () => {
  const d = new Date(Date.now());
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};
const blank = () => ({
  petitionId: '',
  courtCaseId: '',
  type: '',
  on: today(),
  time: '',
  noticeSentOn: '',
  changeOfPermanency: false,
});

/**
 * Increment 241 (OOH-12, OOH-13; spec part B §B2 Schedule hearing and Update hearing): Hearing
 * Details. The banners (`court.hearing-alerts`), the Court case numbers dialog, Schedule hearing
 * (the court petition and its court case number, Scheduled Hearing Type, Hearing Date and Time, the
 * notice date and the change of permanency check box; Clear / Add hearing), the hearing grid and,
 * from its Update action, the Update Hearing form.
 */
@Component({
  selector: 'ccwis-court-hearings',
  imports: [
    FormsModule,
    AlertComponent,
    DataGridComponent,
    EmptyStateComponent,
    IconComponent,
    PriorityAlertsComponent,
    CourtCaseDialogComponent,
    HearingOutcomeComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './court-hearings.component.html',
  styleUrl: './court-section.component.css',
})
export class CourtHearingsComponent {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly court = input.required<CourtView>();
  readonly saved = output<string>();

  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly updating = signal<HearingRow | null>(null);
  protected f = blank();
  protected readonly clientsOf = petitionClients;
  private readonly dialog = viewChild(CourtCaseDialogComponent);

  /** Increment 258: the agency's hearing banners as priority alerts. */
  protected readonly alerts = computed<PriorityAlert[]>(() =>
    hearingAlerts(this.court().hearingAlerts ?? []),
  );

  /** Increment 258: choosing a hearing alert moves to the hearing grid. */
  protected toGrid(): void {
    const grid = document.getElementById('hearing-grid');
    grid?.scrollIntoView({ block: 'start' });
    grid?.focus();
  }

  /** Petitions a hearing can be scheduled on: open, not locked by a TPR order. */
  protected readonly openPetitions = computed(() =>
    this.court().petitions.filter((p) => p.status === 'open' && !p.locked),
  );

  protected readonly rows = computed<HearingRow[]>(() =>
    this.court()
      .petitions.flatMap((p) => p.hearings.map((h) => ({ id: h.id, hearing: h, petition: p })))
      .sort((a, b) => a.hearing.scheduledAt.localeCompare(b.hearing.scheduledAt)),
  );

  protected readonly columns = computed<GridColumn<HearingRow>[]>(() => {
    const c = this.court();
    const type = (r: HearingRow) => this.codes.label('hearing-type', r.hearing.type);
    return [
      { key: 'petition', label: 'Court petition ID', value: (r) => courtPetitionId(r.petition) },
      {
        key: 'clients',
        label: 'Hearing clients',
        value: (r) =>
          petitionClients(r.petition)
            .map((x) => x.name)
            .join(', '),
      },
      { key: 'type', label: 'Scheduled hearing type', value: type },
      {
        key: 'at',
        label: 'Hearing date and time',
        value: (r) => this.dateTime(r.hearing.scheduledAt),
        sortValue: (r) => r.hearing.scheduledAt,
      },
      {
        key: 'status',
        label: 'Hearing status',
        value: (r) => HEARING_STATUS[r.hearing.status] ?? r.hearing.status,
        pill: (r) => hearingTone(r.hearing.status),
      },
      { key: 'notes', label: 'Hearing notes', value: (r) => this.notes(r.hearing) },
      ...(c.canRecord
        ? ([
            {
              key: 'action',
              label: 'Action',
              value: () => '',
              sortable: false,
              filterable: false,
              action: {
                label: () => 'Update',
                ariaLabel: (r) =>
                  `Update the ${type(r).toLowerCase()} hearing of ${this.dateTime(r.hearing.scheduledAt)}`,
                disabled: (r) => r.hearing.status !== 'scheduled' || (r.hearing.locked ?? r.petition.locked),
                run: (r) => this.update(r),
              },
            },
          ] satisfies GridColumn<HearingRow>[])
        : []),
    ];
  });

  /** The court case numbers of the chosen petition's clients. */
  protected courtCasesFor(petitionId: string) {
    const p = this.court().petitions.find((x) => x.id === petitionId);
    if (!p) return [];
    const ids = petitionClients(p).map((x) => x.id);
    return (this.court().courtCases ?? []).filter((cc) => ids.includes(cc.clientPersonId));
  }

  protected petitionLabel(p: PetitionView): string {
    return `${this.codes.label('petition-type', p.type)} · ${p.childName} · Court petition ID ${courtPetitionId(p)}`;
  }

  protected choosePetition(id: string): void {
    this.f.petitionId = id;
    if (!this.courtCasesFor(id).some((cc) => cc.id === this.f.courtCaseId)) this.f.courtCaseId = '';
  }

  protected openCourtCases(): void {
    this.dialog()?.open();
  }

  protected clear(): void {
    this.f = blank();
    this.problem.set(null);
  }

  protected complete(): boolean {
    return !!(this.f.petitionId && this.f.type && this.f.on && this.f.time);
  }

  protected add = async (): Promise<void> => {
    const f = this.f;
    this.problem.set(null);
    this.busy.set(true);
    try {
      await this.api.courtPost(`petitions/${f.petitionId}/hearings`, {
        type: f.type,
        scheduledAt: dateAndTime(f.on, f.time),
        ...(f.courtCaseId ? { courtCaseId: f.courtCaseId } : {}),
        details: {
          ...(f.noticeSentOn ? { noticeSentOn: f.noticeSentOn } : {}),
          changeOfPermanency: f.changeOfPermanency,
        },
      });
      this.f = blank();
      this.saved.emit(HEARING_SAVED);
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  };

  protected update(r: HearingRow): void {
    this.updating.set(r);
    setTimeout(() => document.getElementById('hearing-update')?.focus());
  }

  protected updated(message: string): void {
    this.updating.set(null);
    this.saved.emit(message);
  }

  protected dateTime(at: string): string {
    const d = new Date(at);
    return `${shortDate(at)} ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
  }

  /** The notes, then the saved hearing details (increment 184), as one line. */
  protected notes(h: HearingView): string {
    const d = h.details ?? {};
    const flag = (on: boolean | undefined, text: string) => (on ? [text] : []);
    const name = (id: string) => this.court().members?.find((m) => m.id === id)?.name ?? 'Client';
    return [
      ...(h.note ? [h.note] : []),
      ...(d.hearingTypes?.length
        ? ['Hearing type: ' + d.hearingTypes.map((t) => this.codes.label('hearing-type', t)).join(', ')]
        : []),
      ...(h.courtCaseId
        ? [
            'Court case number ' +
              ((this.court().courtCases ?? []).find((x) => x.id === h.courtCaseId)?.courtCaseNumber ?? ''),
          ]
        : []),
      ...(d.magistrate ? ['Magistrate ' + d.magistrate] : []),
      ...(h.judge ? ['Judge ' + h.judge] : []),
      ...(d.noticeSentOn ? ['Notice sent ' + shortDate(d.noticeSentOn)] : []),
      ...(d.state || d.county ? [[d.county, d.state].filter(Boolean).join(', ')] : []),
      ...flag(d.changeOfPermanency, 'Change of permanency requested'),
      ...flag(d.changeOfPermanencyFtdm, 'Family team decision meeting held'),
      ...(d.noFurtherInvolvementPersonIds?.length
        ? ['No further involvement with the court: ' + d.noFurtherInvolvementPersonIds.map(name).join(', ')]
        : flag(d.noFurtherInvolvement, 'No further involvement with the court')),
      ...flag(d.exceptionAppealFiled, 'Exception or appeal filed'),
      ...(h.continuanceReason ? [h.continuanceReason] : []),
    ].join(' · ');
  }
}
