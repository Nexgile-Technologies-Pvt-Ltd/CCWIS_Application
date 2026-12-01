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
import { AddressSearchComponent } from '../../../shared/address-search.component';
import { AlertComponent, IconComponent, shortDate, shortDateTime } from '@ccwis/design/angular';
import { CcwisApi } from '../../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../../core/api/api';
import { agencyToday } from '../../../core/session/session.service';
import { DocumentsPanelComponent } from '../../../shared/documents-panel.component';
import { CodeLabels } from '../../../shared/labels';
import {
  type AlertRow,
  type AttendanceRow,
  type BidRow,
  bodyOf,
  ALERT_GUARD,
  BID_GUARD,
  draftOf,
  EDUCATION_SAVED,
  type EducationDraft,
  missingOf,
  REPORT_CARDS,
  type SchoolEntry,
} from './education-draft';

const EMPTY_BID: BidRow = { placementOn: '', placementInfo: '', determination: '', meetingOn: '' };
const EMPTY_ALERT: AlertRow = { actionType: '', startOn: '', endOn: '' };

/**
 * CJAMS Education Details (increment 155; video 1 f0095–f0103, video 3 f0087–f0091): the school
 * chosen from the directory fills the main office number and the school address; the CJAMS required
 * fields; no future dates on the pickers; Best Interest Determination and Education Alerts rows
 * saved with the record ("UPDATE"); the Attendance Information history; the quarterly report cards.
 * The grids and documents open once the record is saved, as CJAMS notes.
 */
@Component({
  selector: 'ccwis-education-form',
  imports: [IconComponent, FormsModule, AlertComponent, DocumentsPanelComponent, AddressSearchComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './education-form.component.html',
  styleUrl: './education-form.component.css',
})
export class EducationFormComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly personId = input.required<string>();
  /** The saved record being changed, or null for "Add New Education Info". */
  readonly item = input<Record<string, unknown> | null>(null);
  readonly schools = input<readonly SchoolEntry[]>([]);
  readonly changed = output<string>();
  /** CW-ASMT-004: a new record's first save (its id), so the form stays open for the BID and alerts. */
  readonly created = output<string>();
  readonly cancelled = output<void>();

  protected readonly today = agencyToday();
  protected readonly date = shortDate;
  protected readonly when = shortDateTime;
  protected readonly reportCards = REPORT_CARDS;
  protected readonly busy = signal(false);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly missing = signal<string[]>([]);
  protected readonly saved = computed(() => !!this.item()?.['id']);
  protected readonly attendance = computed(
    () => (this.item()?.['attendanceHistory'] ?? []) as AttendanceRow[],
  );
  protected d: EducationDraft = draftOf(null);
  protected bid: BidRow | null = null;
  protected bidIndex = -1;
  protected alert: AlertRow | null = null;
  protected alertIndex = -1;
  protected readonly gridProblem = signal('');
  /** Increment 248 (B8): which ADD was pressed before the record was saved. */
  protected readonly guard = signal<'bid' | 'alert' | null>(null);
  protected readonly bidGuard = BID_GUARD;
  protected readonly alertGuard = ALERT_GUARD;

  ngOnInit(): void {
    this.d = draftOf(this.item());
  }

  /** CJAMS type-ahead: a directory school fills the office number and the school address. */
  protected schoolChanged(name: string): void {
    const s = this.schools().find((x) => x.name.toLowerCase() === name.trim().toLowerCase());
    const v = this.d.values;
    v.schoolCode = s?.key ?? '';
    if (!s) return;
    v.school = s.name;
    v.officePhone = s.phone;
    v.addressLine1 = s.line1;
    v.addressLine2 = s.line2;
    v.city = s.city;
    v.state = s.state;
    v.county = s.county;
    v.postalCode = s.postalCode;
  }

  /** CJAMS CLEAR: back to the record as saved (or empty for a new one). */
  protected clear(): void {
    this.d = draftOf(this.item());
    this.missing.set([]);
    this.problem.set(null);
  }

  /** B8 ADD: kept enabled; before the first save it explains why instead of opening the row. */
  protected addBid(): void {
    if (!this.saved()) return this.guard.set('bid');
    this.editBid();
  }
  protected addAlert(): void {
    if (!this.saved()) return this.guard.set('alert');
    this.editAlert();
  }

  protected editBid(i = -1): void {
    this.guard.set(null);
    this.gridProblem.set('');
    this.bidIndex = i;
    this.bid = { ...(i >= 0 ? this.d.bestInterest[i]! : EMPTY_BID) };
  }
  protected keepBid(): void {
    const b = this.bid;
    if (!b) return;
    if (!b.placementOn || !b.determination)
      return this.gridProblem.set('Enter the placement date and the best interest determination.');
    if (this.bidIndex >= 0) this.d.bestInterest[this.bidIndex] = b;
    else this.d.bestInterest.push(b);
    this.bid = null;
  }

  protected editAlert(i = -1): void {
    this.guard.set(null);
    this.gridProblem.set('');
    this.alertIndex = i;
    this.alert = { ...(i >= 0 ? this.d.alerts[i]! : EMPTY_ALERT) };
  }
  protected keepAlert(): void {
    const a = this.alert;
    if (!a) return;
    if (!a.actionType || !a.startOn) return this.gridProblem.set('Enter the action type and the start date.');
    if (a.endOn && a.endOn < a.startOn) return this.gridProblem.set('The end date is before the start date.');
    if (this.alertIndex >= 0) this.d.alerts[this.alertIndex] = a;
    else this.d.alerts.push(a);
    this.alert = null;
  }
  protected removeAlert(i: number): void {
    this.d.alerts.splice(i, 1);
  }

  protected async save(): Promise<void> {
    const missing = missingOf(this.d);
    this.missing.set(missing);
    if (missing.length) return;
    this.problem.set(null);
    this.busy.set(true);
    try {
      const item = this.item();
      const body = bodyOf(this.d);
      if (item?.['id'])
        await this.api.personPut(
          this.personId(),
          `sections/education/${String(item['id'])}`,
          body,
          Number(item['version']),
        );
      else {
        const { id } = await this.api.personPost(this.personId(), 'sections/education', body);
        this.guard.set(null);
        this.created.emit(id);
      }
      this.changed.emit(EDUCATION_SAVED);
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
