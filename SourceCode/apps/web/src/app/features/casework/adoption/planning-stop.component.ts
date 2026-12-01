import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  AlertComponent,
  ConfirmDialogComponent,
  ConfirmService,
  IconComponent,
  SectionMenuComponent,
  shortDateTime,
} from '@ccwis/design/angular';
import type { AdoptionStepperView } from '../../../core/api/adoption-types';
import { CcwisApi, type ServiceCaseView } from '../../../core/api/ccwis-api';
import { AdoptionSectionComponent } from '../adoption-section.component';
import { PlanningDisclosureComponent } from './planning-disclosure.component';
import { PlanningEffortsComponent } from './planning-efforts.component';
import { PlanningNarrativeComponent } from './planning-narrative.component';
import type { SubStepSaved } from './planning-save';
import { approvalStatus, FIRST_SUB_STEP, nextSubStep, subStepMenu } from './planning-steps';
import { PlanningTiesComponent } from './planning-ties.component';

/**
 * Increment 281 (ADP1-35…ADP1-39, ADP2-1…ADP2-5, ADP2-30, ADP2-34, ADP3-1…ADP3-19): the Adoption
 * planning stop. A second-level bar holds the video's five sub-steps (Adoption efforts, Emotional
 * ties, Narrative, Applicable child assessment, Disclosure checklist) and the agency's own adoption
 * steps (Q12). The notices show inline while they apply (D15); switching sub-step with unsaved changes
 * asks first (D13). The disclosure checklist's footer shows the approval status, who submitted and
 * approved it and when; the supervisor approves or denies there, which approves the planning step.
 */
@Component({
  selector: 'ccwis-planning-stop',
  imports: [
    RouterLink,
    AlertComponent,
    ConfirmDialogComponent,
    IconComponent,
    SectionMenuComponent,
    AdoptionSectionComponent,
    PlanningDisclosureComponent,
    PlanningEffortsComponent,
    PlanningNarrativeComponent,
    PlanningTiesComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './planning-stop.component.html',
  styleUrl: './planning-substep.css',
})
export class PlanningStopComponent {
  private readonly api = inject(CcwisApi);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly confirm = inject(ConfirmService);
  readonly view = input.required<AdoptionStepperView>();
  readonly caseView = input<ServiceCaseView | null>(null);
  /** The sub-step from the route (`…/adoption-planning/:sub`). */
  readonly sub = input<string>('');
  /** A save or decision: the page reloads and shows the message. */
  readonly saved = output<string>();
  readonly failed = output<unknown>();
  /** Go to a sub-step (the page navigates). */
  readonly openSub = output<string>();

  protected readonly dirty = signal(false);
  protected readonly busy = signal(false);
  protected readonly note = signal('');
  protected readonly dateTime = shortDateTime;

  protected readonly current = computed(() => this.sub() || FIRST_SUB_STEP);
  protected readonly menu = computed(() => subStepMenu(this.view().planning?.subSteps ?? []));
  protected readonly acaStep = computed(() => this.view().planning?.subSteps.find((s) => s.key === 'aca'));
  protected readonly status = computed(() => {
    const p = this.view().planning;
    return p ? approvalStatus(p) : '';
  });

  protected value(e: Event): string {
    return (e.target as HTMLTextAreaElement).value;
  }

  /** D13: a sub-step switch with unsaved changes asks first, in the app's unsaved-changes dialog. */
  protected async pick(key: string): Promise<void> {
    if (key === this.current()) return;
    if (this.dirty()) {
      if (!(await this.confirm.unsavedChanges())) return;
      this.dirty.set(false);
      // The app's leave guard does not ask again for the changes the worker chose to discard.
      this.host.nativeElement
        .querySelectorAll('form.ng-dirty')
        .forEach((f) => f.setAttribute('data-discarded', ''));
    }
    this.openSub.emit(key);
  }

  protected done(s: SubStepSaved): void {
    this.dirty.set(false);
    this.saved.emit(s.message);
    if (s.next) this.openSub.emit(nextSubStep(this.view().planning?.subSteps ?? [], this.current()));
  }

  /** ADP3-18: Approve ("Adoption planning is approved successfully.") or Denied (with comments). */
  protected async decide(decision: 'approve' | 'return'): Promise<void> {
    const d = this.view().planning?.decision;
    if (!d) return;
    this.busy.set(true);
    try {
      const out = (await this.api.decideApproval(d, decision, this.note().trim() || undefined)) as {
        message?: string;
      } | null;
      this.note.set('');
      this.saved.emit(
        out?.message ?? (decision === 'approve' ? 'Adoption planning is approved successfully.' : 'Denied.'),
      );
    } catch (err) {
      this.failed.emit(err);
    } finally {
      this.busy.set(false);
    }
  }
}
