import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlertComponent, EmptyStateComponent, IconComponent, shortDate } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import type { ServiceCaseView } from '../../core/api/casework-types';
import { toProblem } from '../../core/api/api';
import { agencyToday } from '../../core/session/session.service';
import { CodeLabels, personName } from '../../shared/labels';

type Plan = NonNullable<ServiceCaseView['visitationPlans']>[number];

const TABLES = [
  'visit-frequency',
  'visit-court-ordered',
  'visit-conditions',
  'visit-duration',
  'visit-location',
  'visit-transportation',
] as const;

/**
 * Visitation plans (increment 95; increment 237: OOH-39 and B12 "Add visitation plan"). A child in
 * out-of-home care must have one, so the section says which children still need one. The grid is
 * CLIENT NAME / ESTABLISHED DATE / END DATE / ACTION; the form has every B12 field: Client,
 * Established Date*, End Date, Person Involved, Court Ordered?, No visits allowed?, Conditions and
 * Comments, Frequency, Visit Duration, Explain, Location, Child and Visitor Transportation each with
 * Explain, and Explain Visit Plan.
 */
@Component({
  selector: 'ccwis-visitation-plans',
  imports: [IconComponent, FormsModule, AlertComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './visitation-plans.component.html',
  styles: `
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem 1rem;
      align-items: flex-end;
    }
    .grow {
      flex: 1 1 16rem;
    }
    .who {
      display: inline-block;
      margin-inline-start: 0.5rem;
      font-weight: 700;
    }
    .small {
      display: block;
      font-size: 0.875rem;
    }
    .actions {
      display: flex;
      gap: 0.5rem;
    }
  `,
})
export class VisitationPlansComponent {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly case = input.required<ServiceCaseView>();
  readonly editable = input(false);
  readonly changed = output<string>();

  protected readonly busy = signal(false);
  protected readonly problem = signal('');
  protected readonly open = signal(false);
  protected readonly editing = signal<Plan | null>(null);
  protected readonly date = shortDate;
  protected readonly name = personName;
  protected readonly children = computed(() => this.case().members.filter((m) => m.roles.includes('child')));
  protected readonly needed = computed(() => this.case().visitationPlanNeeded ?? []);
  protected draft = this.blank();

  constructor() {
    for (const t of TABLES) void this.codes.load(t);
  }

  protected others() {
    return this.case().members.filter((m) => m.personId !== this.draft.childPersonId);
  }

  protected childName(id: string): string {
    return personName(this.case().members.find((m) => m.personId === id)?.person);
  }

  protected summary(v: Plan): string {
    if (v.noVisits) return 'No visits allowed';
    const who = (v.personIds ?? []).map((id) => this.childName(id)).join(', ') || v.visitor || '';
    return [
      who && `with ${who}`,
      v.frequency && this.codes.label('visit-frequency', v.frequency),
      v.conditions && this.codes.label('visit-conditions', v.conditions),
    ]
      .filter(Boolean)
      .join(' · ');
  }

  protected ready(): boolean {
    const d = this.draft;
    if (!d.childPersonId || !d.establishedOn) return false;
    // Demo validation of video 15 (OOH-39): the server needs at least one person involved (a plan
    // from before Person Involved keeps its free-text visitor); the screen says so before Save.
    const involved = Object.keys(d.people).some((k) => d.people[k] && k !== d.childPersonId);
    if (!involved && !d.visitor.trim()) return false;
    if (d.noVisits) return d.details.trim().length > 0;
    return Boolean(d.frequency);
  }

  protected courtChanged(): void {
    if (this.draft.courtOrdered === 'ordered-not-to-visit') this.draft.noVisits = true;
  }

  protected start(): void {
    this.editing.set(null);
    this.draft = this.blank();
    // One child on the case: it is the client.
    if (this.children().length === 1) this.draft.childPersonId = this.children()[0]!.personId;
    this.open.set(true);
  }

  protected edit(v: Plan): void {
    this.editing.set(v);
    this.draft = {
      childPersonId: v.childPersonId,
      establishedOn: v.establishedOn,
      endOn: v.endOn ?? '',
      people: Object.fromEntries((v.personIds ?? []).map((id) => [id, true])),
      courtOrdered: v.courtOrdered ?? '',
      noVisits: v.noVisits ?? false,
      conditions: v.conditions ?? (v.supervised ? 'supervised' : ''),
      conditionsExplanation: v.conditionsExplanation ?? '',
      frequency: v.frequency ?? '',
      duration: v.duration ?? '',
      scheduleExplanation: v.scheduleExplanation ?? '',
      locations: Object.fromEntries((v.locations ?? []).map((k) => [k, true])),
      childTransport: v.childTransport ?? '',
      childTransportExplanation: v.childTransportExplanation ?? '',
      parentTransport: v.parentTransport ?? '',
      parentTransportExplanation: v.parentTransportExplanation ?? '',
      details: v.details ?? '',
      visitor: v.visitor ?? '',
      location: v.location ?? '',
    };
    this.open.set(true);
  }

  protected cancel(): void {
    this.open.set(false);
    this.editing.set(null);
    this.problem.set('');
  }

  protected async save(): Promise<void> {
    const d = this.draft;
    const opt = (v: string) => (v.trim() ? v.trim() : null);
    const body = {
      childPersonId: d.childPersonId,
      establishedOn: d.establishedOn,
      endOn: d.endOn || null,
      personIds: Object.keys(d.people).filter((k) => d.people[k] && k !== d.childPersonId),
      courtOrdered: d.courtOrdered || null,
      noVisits: d.noVisits,
      conditions: d.conditions || null,
      conditionsExplanation: opt(d.conditionsExplanation),
      frequency: d.frequency || null,
      duration: d.duration || null,
      scheduleExplanation: opt(d.scheduleExplanation),
      locations: Object.keys(d.locations).filter((k) => d.locations[k]),
      childTransport: d.childTransport || null,
      childTransportExplanation: opt(d.childTransportExplanation),
      parentTransport: d.parentTransport || null,
      parentTransportExplanation: opt(d.parentTransportExplanation),
      details: opt(d.details),
      // Kept from a plan made before Person Involved (increment 95).
      ...(d.visitor.trim().length >= 2 ? { visitor: d.visitor.trim() } : {}),
      ...(d.location.trim() ? { location: d.location.trim() } : {}),
    };
    const editing = this.editing();
    this.busy.set(true);
    this.problem.set('');
    try {
      if (editing)
        await this.api.caseworkPut(
          `cases/${this.case().id}/visitation-plans/${editing.id}`,
          body,
          editing.version ?? 0,
        );
      else await this.api.casework(`cases/${this.case().id}/visitation-plans`, body);
      this.cancel();
      this.changed.emit(
        editing ? 'Visitation plan updated successfully' : 'Visitation plan added successfully',
      );
    } catch (err) {
      const p = toProblem(err);
      this.problem.set([p.message, ...p.details.map((x) => x.message)].join(' '));
    } finally {
      this.busy.set(false);
    }
  }

  private blank() {
    return {
      childPersonId: '',
      establishedOn: agencyToday(),
      endOn: '',
      people: {} as Record<string, boolean>,
      courtOrdered: '',
      noVisits: false,
      conditions: '',
      conditionsExplanation: '',
      frequency: '',
      duration: '',
      scheduleExplanation: '',
      locations: {} as Record<string, boolean>,
      childTransport: '',
      childTransportExplanation: '',
      parentTransport: '',
      parentTransportExplanation: '',
      details: '',
      visitor: '',
      location: '',
    };
  }
}
