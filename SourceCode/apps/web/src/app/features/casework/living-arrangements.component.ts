import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AddressSearchComponent } from '../../shared/address-search.component';
import {
  AlertComponent,
  EmptyStateComponent,
  IconComponent,
  shortDate,
  shortDateTime,
} from '@ccwis/design/angular';
import {
  type ArrangementDetails,
  CcwisApi,
  type LivingArrangementView,
  type ServiceCaseView,
} from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { LivingArrangementApi } from '../../core/api/living-arrangement-api';
import { CodeLabels, personName, statusOf } from '../../shared/labels';
import { ApprovalTrailComponent } from '../../shared/approval-trail.component';
import { DocumentsPanelComponent } from '../../shared/documents-panel.component';
import {
  blankHospital,
  type Hospital,
  hospitalBody,
  HospitalizationFieldsComponent,
} from './hospitalization-fields.component';
import { HealthPassportComponent } from './health-passport.component';
import { arrangementChild, caseArrangements } from './health-passport';
import { localInput, toIso } from './placement-form.component';

export const LIVING_ARRANGEMENT_CODES = [
  'living-arrangement-type',
  'living-arrangement-relationship',
  'hospitalization-reason',
  'overstay-reason',
  'hospitalization-type',
  'placement-reminder',
  // Increment 229 (OOH-D-45): the two discharge lists.
  'hospital-discharge-recommendation',
  'placement-after-discharge',
] as const;
/** The types that show the hospitalization block (FD 15 ¶261); the server checks its own rule. */
const HOSPITAL_TYPES = [
  'er-medical',
  'er-psychiatric',
  'inpatient-medical',
  'inpatient-psychiatric',
  'hospital',
];
/** Increment 229 (workflow v3): the states its worker may still correct. */
const EDITABLE = ['submitted', 'returned'];

type Draft = ReturnType<typeof blankDraft>;
function blankDraft() {
  const now = localInput();
  return {
    childPersonId: '',
    type: '',
    // Increment 229 (spec part B, B7): Start Date* and Start Time* as two fields.
    startDate: now.slice(0, 10),
    startTime: now.slice(11, 16),
    primaryCaregiverPersonId: '',
    secondaryCaregiverPersonId: '',
    relationshipToChild: '',
    caregiver1: '',
    caregiver2: '',
    line1: '',
    line2: '',
    city: '',
    state: '',
    county: '',
    zip: '',
    homePhone: '',
    workPhone: '',
    comments: '',
    luggageHad: '' as '' | 'yes' | 'no',
    luggageNew: '' as '' | 'yes' | 'no',
  };
}

/** Increment 229: the form filled from a recorded arrangement, to correct it. */
function draftOf(a: LivingArrangementView, child: string): Draft {
  const d = a.details ?? {};
  const start = localInput(a.startAt);
  return {
    childPersonId: child,
    type: a.type,
    startDate: start.slice(0, 10),
    startTime: start.slice(11, 16),
    primaryCaregiverPersonId: a.primaryCaregiverPersonId ?? '',
    secondaryCaregiverPersonId: a.secondaryCaregiverPersonId ?? '',
    relationshipToChild: d.relationshipToChild ?? '',
    caregiver1: d.caregiver1 ?? '',
    caregiver2: d.caregiver2 ?? '',
    line1: d.address?.line1 ?? '',
    line2: d.address?.line2 ?? '',
    city: d.address?.city ?? '',
    state: d.address?.state ?? '',
    county: d.address?.county ?? '',
    zip: d.address?.zip ?? '',
    homePhone: d.address?.homePhone ?? '',
    workPhone: d.address?.workPhone ?? '',
    comments: d.comments ?? '',
    luggageHad: d.luggage?.had ?? '',
    luggageNew: d.luggage?.newPurchased ?? '',
  };
}

/** Increment 229: the hospitalization answers of a recorded arrangement, as the form edits them. */
function hospitalOf(a: LivingArrangementView): Hospital {
  const h = a.details?.hospitalization;
  if (!h) return blankHospital();
  const { type: _derived, ...rest } = h;
  return {
    ...blankHospital(),
    ...rest,
    hospitalAddress: { ...(h.hospitalAddress ?? {}) },
    ...(h.erStartAt ? { erStartAt: localInput(h.erStartAt) } : {}),
  };
}

/** One row of the per-child grid (OOH-D-43): Type, Name, Address, Start, End, Status, Action. */
export interface ArrangementRow {
  readonly a: LivingArrangementView;
  readonly editable: boolean;
  readonly returned: boolean;
}

/**
 * Living arrangements on the service case (increments 9, 176; FD 15 ¶204-282): with or without a
 * removal, sent to the supervisor; the caregiver, contact, luggage and hospitalization fields. A
 * runaway needs the missing-child report to law enforcement within 24 hours.
 *
 * Increment 229 (OOH-D-37, 42, 43, 45, 47; spec part B, B7): a grid per child with Address and
 * Action columns and the approval trail of each arrangement; the worker corrects one in Review or
 * returned and sends a returned one again; the health passport.
 */
@Component({
  selector: 'ccwis-living-arrangements',
  imports: [
    FormsModule,
    AlertComponent,
    IconComponent,
    HospitalizationFieldsComponent,
    DocumentsPanelComponent,
    ApprovalTrailComponent,
    HealthPassportComponent,
    EmptyStateComponent,
    AddressSearchComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './living-arrangements.component.html',
  styleUrl: './removals-section.component.css',
  styles: `
    .small {
      font-size: 0.85rem;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.35rem;
    }
  `,
})
export class LivingArrangementsComponent {
  private readonly api = inject(CcwisApi);
  private readonly living = inject(LivingArrangementApi);
  protected readonly codes = inject(CodeLabels);
  readonly case = input.required<ServiceCaseView>();
  readonly canWork = input(false);
  /**
   * Increment 229 (seam for 228's Add chooser, OOH-D-21): the child person ids to open the
   * create form for. The form starts with the first chosen child.
   */
  readonly startFor = input<readonly string[]>([]);
  readonly changed = output<string>();

  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly date = shortDate;
  protected readonly dateTime = shortDateTime;
  protected readonly name = personName;
  protected readonly statusOf = statusOf;
  protected readonly children = computed(() => this.case().members.filter((m) => m.roles.includes('child')));
  protected readonly adults = computed(() => this.case().members.filter((m) => !m.roles.includes('child')));
  protected readonly all = computed<readonly LivingArrangementView[]>(() => caseArrangements(this.case()));
  protected readonly open = computed(() => this.all().filter((a) => !a.endAt && a.status !== 'returned'));
  /** Increment 229 (OOH-D-43): the arrangements of each child, newest first. */
  protected readonly grid = computed(() =>
    this.children().map((m) => ({
      child: m,
      rows: this.all()
        .filter((a) => arrangementChild(this.case(), a) === m.personId)
        .map((a): ArrangementRow => ({
          a,
          editable: EDITABLE.includes(a.status ?? ''),
          returned: a.status === 'returned',
        })),
    })),
  );
  /** Increment 229: the arrangement being corrected (null: a new one), and the open trail. */
  protected readonly editing = signal<LivingArrangementView | null>(null);
  protected readonly trailOf = signal<string | null>(null);
  /** Bumped after every save, so the embedded trail and passport load again. */
  protected readonly reloads = signal(0);

  protected start: Draft = blankDraft();
  protected hospital: Hospital = blankHospital();
  protected report: Record<string, { reportedAt: string; reference: string }> = {};
  protected end: Record<string, { endAt: string; note: string }> = {};

  constructor() {
    effect(() => {
      const [first] = this.startFor();
      if (first) this.start = { ...blankDraft(), childPersonId: first };
    });
  }

  protected isHospital(): boolean {
    return HOSPITAL_TYPES.includes(this.start.type);
  }
  protected childName(id: string | null | undefined): string {
    return this.name(this.case().members.find((m) => m.personId === id)?.person);
  }
  protected reportFor(id: string) {
    return (this.report[id] ??= { reportedAt: localInput(), reference: '' });
  }
  protected endFor(id: string) {
    return (this.end[id] ??= { endAt: localInput(), note: '' });
  }
  protected toggleTrail(id: string): void {
    this.trailOf.update((open) => (open === id ? null : id));
  }

  protected complete(): boolean {
    const s = this.start;
    const base = !!s.childPersonId && !!s.type && !!s.startDate && !!s.startTime && !!s.luggageHad;
    if (!this.isHospital()) return base;
    const h = this.hospital;
    return (
      base &&
      !!h.hospitalName.trim() &&
      !!h.reason &&
      (h.erVisit !== 'yes' || !!h.erStartAt) &&
      (h.overstay !== 'yes' || !!h.overstayReason)
    );
  }

  /** Increment 229 (OOH-D-42): open the form on a recorded arrangement to correct it. */
  protected edit(a: LivingArrangementView): void {
    this.problem.set(null);
    this.editing.set(a);
    this.start = draftOf(a, arrangementChild(this.case(), a) ?? '');
    this.hospital = hospitalOf(a);
  }
  protected cancelEdit(): void {
    this.editing.set(null);
    this.start = blankDraft();
    this.hospital = blankHospital();
  }

  /** The form's answers as the API takes them. */
  private body() {
    const s = this.start;
    const details: ArrangementDetails = {
      ...(s.relationshipToChild ? { relationshipToChild: s.relationshipToChild } : {}),
      ...(s.caregiver1.trim() ? { caregiver1: s.caregiver1 } : {}),
      ...(s.caregiver2.trim() ? { caregiver2: s.caregiver2 } : {}),
      ...(s.line1.trim()
        ? {
            address: {
              line1: s.line1,
              state: s.state,
              county: s.county,
              zip: s.zip,
              ...(s.line2.trim() ? { line2: s.line2 } : {}),
              ...(s.city.trim() ? { city: s.city } : {}),
              ...(s.homePhone.trim() ? { homePhone: s.homePhone } : {}),
              ...(s.workPhone.trim() ? { workPhone: s.workPhone } : {}),
            },
          }
        : {}),
      ...(s.comments.trim() ? { comments: s.comments } : {}),
      // Increment 229 (B7): new luggage is asked only when the child had none.
      ...(s.luggageHad
        ? {
            luggage: {
              had: s.luggageHad,
              ...(s.luggageHad === 'no' && s.luggageNew ? { newPurchased: s.luggageNew } : {}),
            },
          }
        : {}),
      ...(this.isHospital() ? { hospitalization: hospitalBody(this.hospital, toIso) } : {}),
    };
    return {
      type: s.type,
      startAt: toIso(`${s.startDate}T${s.startTime}`),
      ...(s.primaryCaregiverPersonId ? { primaryCaregiverPersonId: s.primaryCaregiverPersonId } : {}),
      ...(s.secondaryCaregiverPersonId ? { secondaryCaregiverPersonId: s.secondaryCaregiverPersonId } : {}),
      details,
    };
  }

  protected record = () =>
    this.run(async () => {
      await this.api.casework(`cases/${this.case().id}/living-arrangements`, {
        childPersonId: this.start.childPersonId,
        ...this.body(),
      });
      const hospital = this.isHospital();
      this.start = blankDraft();
      this.hospital = blankHospital();
      // Increment 184 (OOH-52; FD 15 img3/img6, img28): the hospitalization information and the
      // reminders after a placement or living arrangement (code table placement-reminder).
      const reminders = this.codes.options('placement-reminder').map((o) => o.label);
      return [
        'Living arrangement sent for approval.',
        ...(hospital
          ? [
              'Please check the Hospitalization tab of the child’s health records once it is approved and make sure all information is filled out accurately.',
            ]
          : []),
        ...(reminders.length
          ? [`Please record the following if they apply to the child: ${reminders.join('; ')}.`]
          : []),
      ].join(' ');
    });

  /**
   * Increment 229 (OOH-D-42): save the corrections; with `sendAgain`, a returned arrangement then
   * goes to the supervisor again.
   */
  protected saveEdit = (sendAgain: boolean) =>
    this.run(async () => {
      const a = this.editing();
      if (!a) return '';
      const saved = await this.living.edit(a.id, this.body(), a.version);
      if (sendAgain) await this.living.resubmit(a.id, saved.version);
      this.editing.set(null);
      this.start = blankDraft();
      this.hospital = blankHospital();
      return sendAgain
        ? 'Living arrangement corrected and sent again for approval.'
        : 'Living arrangement saved.';
    });

  /** Increment 229 (OOH-D-42): send a returned arrangement again without changes. */
  protected sendAgain = (a: LivingArrangementView) =>
    this.run(async () => {
      await this.living.resubmit(a.id, a.version);
      return 'Living arrangement sent again for approval.';
    });

  protected recordReport = (a: LivingArrangementView) =>
    this.run(async () => {
      const r = this.reportFor(a.id);
      await this.api.caseworkPut(
        `living-arrangements/${a.id}/report`,
        { reportedAt: toIso(r.reportedAt), reference: r.reference },
        a.version, // Increment 132 (F4 phase 1): If-Match.
      );
      return 'Missing-child report recorded.';
    });

  protected finish = (a: LivingArrangementView) =>
    this.run(async () => {
      const e = this.endFor(a.id);
      await this.api.casework(`living-arrangements/${a.id}/end`, {
        endAt: toIso(e.endAt),
        ...(e.note.trim() ? { note: e.note } : {}),
      });
      return 'Living arrangement ended.';
    });

  private async run(work: () => Promise<string>): Promise<void> {
    this.problem.set(null);
    this.busy.set(true);
    try {
      const message = await work();
      this.reloads.update((n) => n + 1);
      this.changed.emit(message);
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
