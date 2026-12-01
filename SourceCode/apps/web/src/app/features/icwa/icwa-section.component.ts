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
import { EmptyStateComponent } from '@ccwis/design/angular';
import { CcwisApi, type ServiceCaseView } from '../../core/api/ccwis-api';
import { CodeLabels, personName } from '../../shared/labels';
import type { CourtView } from '../court/court-types';
import { IcwaChildComponent } from './icwa-child.component';
import { IcwaEarlyNoticesComponent } from './icwa-early-notices.component';
import { IcwaRecordsComponent } from './icwa-records.component';
import { IcwaTransferComponent } from './icwa-transfer.component';
import { IcwaActiveEffortsComponent } from './icwa-active-efforts.component';
import { IcwaComplianceComponent } from './icwa-compliance.component';
import { IcwaCourtRecordsComponent } from './icwa-court-records.component';
import { IcwaEmergencyComponent } from './icwa-emergency.component';
import { IcwaPreferencesComponent } from './icwa-preferences.component';
import { MIFPA_COURT_TABLES } from './icwa-work';

const TABLES = [
  'icwa-respondent',
  'icwa-response',
  'tribe',
  'affiliation-status',
  'notice-method',
  'tribal-response',
  'hearing-type',
  'transfer-requester',
  'transfer-outcome',
  // Increment 79: Minnesota transfer details and records shared with the tribe.
  'transfer-request-method',
  'transfer-good-cause',
  'disclosure-kind',
  'disclosure-content',
  'disclosure-method',
  // Increment 80: MIFPA early notices.
  'early-notice-event',
  'early-notice-written',
  ...MIFPA_COURT_TABLES,
];

/**
 * ICWA for every child of a service case (25 CFR 23; increment 16).
 * Increment 258 (look kit): the banded section card and the kit empty state.
 */
@Component({
  selector: 'ccwis-icwa-section',
  imports: [
    EmptyStateComponent,
    IcwaChildComponent,
    IcwaEarlyNoticesComponent,
    IcwaTransferComponent,
    IcwaRecordsComponent,
    IcwaComplianceComponent,
    IcwaActiveEffortsComponent,
    IcwaPreferencesComponent,
    IcwaCourtRecordsComponent,
    IcwaEmergencyComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="ds-card ds-banded icwa" aria-labelledby="icwa-h">
      <header><h2 id="icwa-h">Indian Child Welfare Act</h2></header>
      <div class="ds-card-body">
        <p class="ds-muted">
          Ask every participant whether there is reason to know a child is an Indian child. Until a tribe or
          the court says otherwise, treat the child as an Indian child.
        </p>
        @if (ready()) {
          @for (m of children(); track m.personId) {
            <ccwis-icwa-child
              [childId]="m.personId"
              [childName]="name(m.person)"
              [caseId]="case().id"
              [canWork]="canWork()"
              [hearings]="hearingsFor(m.personId)"
              (changed)="changed.emit($event)"
            />
            <!-- Increment 179: MIFPA court records. -->
            <ccwis-icwa-compliance [childId]="m.personId" [caseId]="case().id" />
            <ccwis-icwa-early-notices
              [childId]="m.personId"
              [caseId]="case().id"
              [canWork]="canWork()"
              (changed)="changed.emit($event)"
            />
            <ccwis-icwa-transfer
              [childId]="m.personId"
              [caseId]="case().id"
              [canWork]="canWork()"
              [hearings]="heldHearingsFor(m.personId)"
              (changed)="changed.emit($event)"
            />
            <ccwis-icwa-active-efforts
              [childId]="m.personId"
              [caseId]="case().id"
              [canWork]="canWork()"
              [siblings]="siblingsOf(m.personId)"
              (changed)="changed.emit($event)"
            />
            <ccwis-icwa-preferences
              [childId]="m.personId"
              [caseId]="case().id"
              [canWork]="canWork()"
              (changed)="changed.emit($event)"
            />
            <ccwis-icwa-court-records
              [childId]="m.personId"
              [caseId]="case().id"
              [canWork]="canWork()"
              [adults]="adults()"
              (changed)="changed.emit($event)"
            />
            <ccwis-icwa-emergency
              [childId]="m.personId"
              [caseId]="case().id"
              [canWork]="canWork()"
              (changed)="changed.emit($event)"
            />
            <ccwis-icwa-records
              [childId]="m.personId"
              [caseId]="case().id"
              [canWork]="canWork()"
              (changed)="changed.emit($event)"
            />
          } @empty {
            <ds-empty-state art="family" title="No children on this case." />
          }
        }
      </div>
    </section>
  `,
  styleUrl: './icwa.css',
})
export class IcwaSectionComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly codes = inject(CodeLabels);
  readonly case = input.required<ServiceCaseView>();
  readonly changed = output<string>();
  protected readonly ready = signal(false);
  protected readonly court = signal<CourtView | null>(null);
  protected readonly name = personName;
  protected readonly children = computed(() => this.case().members.filter((m) => m.roles.includes('child')));
  /** Increment 179: the case's other children (siblings) and its members who are not children. */
  protected readonly adults = computed(() =>
    this.case()
      .members.filter((m) => !m.roles.includes('child'))
      .map((m) => ({ id: m.personId, name: personName(m.person) })),
  );
  protected siblingsOf(childId: string): { id: string; name: string }[] {
    return this.children()
      .filter((m) => m.personId !== childId)
      .map((m) => ({ id: m.personId, name: personName(m.person) }));
  }
  protected readonly canWork = computed(() => this.case().isFamilyWorker && this.case().status === 'open');

  async ngOnInit(): Promise<void> {
    await this.codes.load(...TABLES);
    this.court.set(await this.api.court<CourtView>(this.case().id).catch(() => null));
    this.ready.set(true);
  }

  protected hearingsFor(childId: string): { id: string; label: string; on: string }[] {
    return (this.court()?.petitions ?? [])
      .filter((p) => p.childPersonId === childId)
      .flatMap((p) => p.hearings.filter((h) => h.status === 'scheduled'))
      .map((h) => ({
        id: h.id,
        on: h.scheduledAt.slice(0, 10),
        label: `${this.codes.label('hearing-type', h.type)} · ${h.scheduledAt.slice(0, 10)}`,
      }));
  }

  /** Held hearings of the child's petitions, where the court can make transfer findings. */
  protected heldHearingsFor(childId: string): { id: string; label: string }[] {
    return (this.court()?.petitions ?? [])
      .filter((p) => p.childPersonId === childId)
      .flatMap((p) => p.hearings.filter((h) => h.status === 'held'))
      .map((h) => ({
        id: h.id,
        label: `${this.codes.label('hearing-type', h.type)} · ${h.scheduledAt.slice(0, 10)}`,
      }));
  }
}
