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
import {
  AlertComponent,
  ChecklistComponent,
  EmptyStateComponent,
  IconComponent,
  shortDate,
  StatusChipComponent,
} from '@ccwis/design/angular';
import {
  CcwisApi,
  type Provider,
  type RemovalChildCard,
  type RemovalView,
  type ServiceCaseView,
} from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels, personName, statusOf } from '../../shared/labels';
import { PlacementNewComponent } from './placement-new.component';
import { MSG_ADDED } from './placement-entry';
import { PlacementPlanComponent } from './placement-plan.component';
import { RemovalTraffickingComponent } from './removal-trafficking.component';
import { CpsRecordsComponent } from './cps-records.component';
import { RemovalAuditLogComponent } from './removal-audit-log.component';
import { LIVING_ARRANGEMENT_CODES, LivingArrangementsComponent } from './living-arrangements.component';
import { REMOVAL_FORM_CODES, RemovalFormComponent } from './removal-form.component';
import { localInput, PLACEMENT_FORM_CODES, toIso } from './placement-form.component';
import { PLACEMENT_ACTION_CODES } from './placement-actions.component';
import { ChildCardsComponent } from './child-cards.component';
import { ChildPlacementsComponent } from './child-placements.component';
import { type ChecklistChild, RemovalChecklistDialogComponent } from './removal-checklist-dialog.component';
import { type AddChoice, PlacementAddChooserComponent } from './placement-add-chooser.component';
import { PlacementNextStepsDialogComponent } from './placement-next-steps-dialog.component';
import { RemovalReviewComponent } from './removal-review.component';
import { SessionService } from '../../core/session/session.service';
import {
  blockedBeforeChecklist,
  canCreatePlacement,
  canStartRemoval,
  checklistItems,
  childCards,
  namesText,
  ticked,
} from './removal-workspace';

const CODE_TABLES = [
  ...REMOVAL_FORM_CODES,
  ...PLACEMENT_FORM_CODES,
  ...PLACEMENT_ACTION_CODES,
  ...LIVING_ARRANGEMENT_CODES,
  'tpr-exception',
  'placement-end-reason',
  'discharge-reason',
] as const;

type WorkspaceTab = 'removal' | 'placement';
const TABS: readonly (readonly [WorkspaceTab, string])[] = [
  ['removal', 'Child Removal'],
  ['placement', 'Placement'],
];
/** B4 success message (spec part B). Increment 242: code table removal-form-text (`sent`) first. */
export const REMOVAL_SENT = 'Child Removal Information sent to supervisor for approval';

/**
 * Removals and placements on a service case (model2.json `removal`, FD 15; increments 8, 176): the
 * CJAMS removal form and its start date checklist, the shelter care hearing findings, placements
 * with providers and their exit, edit and void, living arrangements, and exit from care. Every step
 * the supervisor must approve goes to the one approval queue.
 *
 * Increment 228 (OOH-D-9, 13, 21, 23, 25, 32, 33; spec part B, B4 and B6): two tabs, Child Removal
 * and Placement (WAI-ARIA tabs: arrow keys, Home and End). Both start with the child cards. The
 * removal tab ticks several siblings (one record each) and shows the blocking Removal Start Date
 * Checklist pop-up on Send for approval. The placement tab's + Add opens the chooser (a living
 * arrangement, or a placement once the removal is approved), and each child has one grid of its
 * placements and living arrangements with the approval trail of every row.
 */
@Component({
  selector: 'ccwis-removals-section',
  imports: [
    FormsModule,
    AlertComponent,
    ChecklistComponent,
    IconComponent,
    StatusChipComponent,
    EmptyStateComponent,
    LivingArrangementsComponent,
    CpsRecordsComponent,
    PlacementNewComponent,
    PlacementPlanComponent,
    RemovalTraffickingComponent,
    RemovalFormComponent,
    RemovalAuditLogComponent,
    ChildCardsComponent,
    ChildPlacementsComponent,
    RemovalChecklistDialogComponent,
    PlacementAddChooserComponent,
    PlacementNextStepsDialogComponent,
    RemovalReviewComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './removals-section.component.html',
  styleUrls: ['./removals-section.component.css', './removals-section.refresh.css'],
})
export class RemovalsSectionComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly case = input.required<ServiceCaseView>();
  /** Emitted after a change, with the confirmation to show once the page has reloaded. */
  readonly changed = output<string>();
  /** Increment 266 (GAP2-31): open Court › Legal Custody for this child after a permanent exit. */
  readonly courtRequested = output<string>();

  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly providers = signal<Provider[]>([]);
  protected readonly editing = signal<RemovalView | null>(null);
  protected readonly name = personName;
  protected readonly date = shortDate;
  protected readonly statusOf = statusOf;
  protected readonly tabs = TABS;
  /** Increment 243 (B6): the message after OK on the next-steps dialog. */
  protected readonly added = MSG_ADDED;
  private readonly checklist = viewChild.required(RemovalChecklistDialogComponent);
  private readonly chooser = viewChild(PlacementAddChooserComponent);
  private readonly nextSteps = viewChild.required(PlacementNextStepsDialogComponent);

  protected hearing: Record<string, { on: string; ctw: boolean; necessary: boolean; efforts: boolean }> = {};
  protected exit: Record<
    string,
    { exitAt: string; exitReason: string; note: string; transferAgency: string }
  > = {};

  /** Increment 228: the draft message of removals saved by the form's Send for approval. */
  private pendingDraftMessage = '';
  /** Increment 228: the tab, and the children ticked on each. */
  protected readonly tab = signal<WorkspaceTab>('removal');
  protected readonly removalPicked = signal<readonly string[]>([]);
  protected readonly placementPicked = signal<readonly string[]>([]);
  /** The children a placement is being created for (after the chooser). */
  protected readonly placing = signal<readonly string[]>([]);
  /** Bound to the living arrangements form (229's `startFor`). */
  protected readonly arrangementFor = signal<readonly string[]>([]);

  protected readonly canWork = computed(() => this.case().isFamilyWorker && this.case().status === 'open');
  /** Increment 242 (B4, OOH-24): a supervisor sees the Removal Status Review and Removal History. */
  private readonly session = inject(SessionService);
  protected readonly canDecide = computed(() => this.session.can('workflow.approval.decide', 'use'));
  protected readonly cards = computed(() => childCards(this.case()));
  /** Children of the case without a removal that has not ended. */
  protected readonly removable = computed(() => {
    const c = this.case();
    const active = new Set(c.removals.filter((r) => r.status !== 'ended').map((r) => r.childPersonId));
    return c.members.filter((m) => m.roles.includes('child') && !active.has(m.personId));
  });
  protected readonly canStart = (card: RemovalChildCard) => canStartRemoval(card, this.case().removals);
  /** The ticked removable children (a child with an open removal cannot stay ticked). */
  protected readonly removalChildIds = computed(() =>
    this.removalPicked().filter((id) => this.removable().some((m) => m.personId === id)),
  );
  protected readonly placementChosen = computed(() => ticked(this.cards(), this.placementPicked()));
  protected readonly placementAllowed = computed(() => canCreatePlacement(this.placementChosen()));
  protected readonly chosenNames = computed(() =>
    namesText(this.placementChosen().map((c) => personName(c.child))),
  );
  /** The in-care removals of the children a placement is being created for, in card order. */
  protected readonly placingRemovals = computed(() => {
    const c = this.case();
    return this.placing().flatMap((id) => {
      const r = c.removals.find(
        (x) => x.childPersonId === id && (x.status === 'in-care' || x.status === 'exit-requested'),
      );
      return r ? [r] : [];
    });
  });
  /** Removals whose placement plan is shown on the Placement tab. */
  protected readonly planned = computed(() =>
    this.case().removals.filter((r) => !['draft', 'submitted', 'returned'].includes(r.status)),
  );

  /** Increment 184 (OOH-41): the placement grid waits for its code tables, so no raw key shows. */
  protected readonly codesReady = signal(false);

  async ngOnInit(): Promise<void> {
    try {
      await this.codes.load(...CODE_TABLES);
    } finally {
      this.codesReady.set(true);
    }
    if (this.case().isFamilyWorker) this.providers.set(await this.api.providers().catch(() => []));
  }

  /** WAI-ARIA tabs: arrow keys move and select, Home and End go to the ends. */
  protected onTabKey(event: KeyboardEvent): void {
    const keys = ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const at = TABS.findIndex(([k]) => k === this.tab());
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? TABS.length - 1
          : (at + (event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1) + TABS.length) %
            TABS.length;
    const key = TABS[next]![0];
    this.tab.set(key);
    queueMicrotask(() => document.getElementById(`rm-tab-${key}`)?.focus());
  }

  protected hearingFor(r: RemovalView) {
    return (this.hearing[r.id] ??= {
      on: r.shelterHearing?.on ?? '',
      ctw: r.shelterHearing?.contraryToWelfare ?? false,
      necessary: r.shelterHearing?.removalNecessary ?? false,
      efforts: r.shelterHearing?.reasonableEfforts ?? false,
    });
  }

  protected exitFor(r: RemovalView) {
    return (this.exit[r.id] ??= { exitAt: localInput(), exitReason: '', note: '', transferAgency: '' });
  }

  protected reasonLabels(r: RemovalView): string {
    return r.reasons.map((x) => this.codes.label('removal-reason', x)).join(', ');
  }

  /** Increment 242 (B4): the success message, from code table removal-form-text. */
  private sentText(): string {
    return this.codes.options('removal-form-text').find((o) => o.key === 'sent')?.label ?? REMOVAL_SENT;
  }

  /** Increment 242 (B4): the reasonable efforts made. */
  protected effortLabels(r: RemovalView): string {
    return (r.efforts?.made ?? []).map((x) => this.codes.label('reasonable-efforts', x)).join(', ');
  }

  /**
   * Increment 228: Send for approval waits only for the checks outside the start-date checklist;
   * the checklist itself is the pop-up, which blocks while an item is not met.
   */
  protected ready(r: RemovalView): boolean {
    return !blockedBeforeChecklist(r);
  }

  protected visibleChecks(r: RemovalView) {
    return r.checks.filter((x) => x.key !== 'start-checklist');
  }

  protected saveHearing = (r: RemovalView) =>
    this.run(async () => {
      const h = this.hearingFor(r);
      await this.api.caseworkPut(
        `removals/${r.id}/shelter-hearing`,
        {
          shelterHearingOn: h.on,
          contraryToWelfare: h.ctw,
          removalNecessary: h.necessary,
          reasonableEfforts: h.efforts,
        },
        r.version,
      );
      return 'Shelter care hearing recorded.';
    });

  /** Increment 228 (OOH-23, B4): Send for approval opens the Removal Start Date Checklist. */
  protected confirmSend(removals: readonly RemovalView[], opener?: EventTarget | null): void {
    this.problem.set(null);
    const children: ChecklistChild[] = removals.map((r) => ({
      removalId: r.id,
      name: personName(r.child),
      items: checklistItems(r.checks),
    }));
    this.checklist().open(children, opener instanceof HTMLElement ? opener : null);
  }

  /** Saved from the form with Send for approval: read the new removals' checks, then the pop-up. */
  protected async sendFromForm(event: { ids: string[]; message: string }): Promise<void> {
    this.editing.set(null);
    this.pendingDraftMessage = event.message;
    try {
      const fresh = await this.api.serviceCase(this.case().id);
      const removals = fresh.removals.filter((r) => event.ids.includes(r.id));
      if (!removals.length) return this.changed.emit(event.message);
      this.confirmSend(removals, document.getElementById('rm-tab-removal'));
    } catch (err) {
      this.problem.set(toProblem(err));
      this.changed.emit(event.message);
    }
  }

  /** OK with every item met: each removal goes to the supervisor. */
  protected async sendChecked(ids: readonly string[]): Promise<void> {
    const draft = this.pendingDraftMessage;
    this.pendingDraftMessage = '';
    this.problem.set(null);
    this.busy.set(true);
    let sent = 0;
    try {
      for (const id of ids) {
        await this.api.casework(`removals/${id}/transitions/submit`);
        sent++;
      }
      this.removalPicked.set([]);
      this.changed.emit(this.sentText());
    } catch (err) {
      this.problem.set(toProblem(err));
      // Drafts saved from the form, or removals already sent, show once the page reloads.
      if (sent) this.changed.emit(`${this.sentText()} (${sent} of ${ids.length}).`);
      else if (draft) this.changed.emit(draft);
    } finally {
      this.busy.set(false);
    }
  }

  /** The pop-up closed without sending: drafts saved from the form still reload the page. */
  protected notSent(): void {
    const draft = this.pendingDraftMessage;
    this.pendingDraftMessage = '';
    if (draft) this.changed.emit(`${draft} Not sent: complete the Removal Start Date Checklist first.`);
  }

  protected requestExit = (r: RemovalView) =>
    this.run(async () => {
      const e = this.exitFor(r);
      await this.api.casework(`removals/${r.id}/transitions/request-exit`, {
        exitAt: toIso(e.exitAt),
        exitReason: e.exitReason,
        ...(e.note.trim() ? { note: e.note } : {}),
        ...(e.exitReason === 'transfer' ? { transferAgency: e.transferAgency } : {}),
      });
      delete this.exit[r.id];
      return 'Exit from care sent to your supervisor.';
    });

  protected saved(message: string): void {
    this.editing.set(null);
    this.removalPicked.set([]);
    this.changed.emit(message);
  }

  /** Increment 228 (OOH-D-21): + Add opens the chooser. */
  protected openChooser(event: Event): void {
    this.chooser()?.open(event.currentTarget as HTMLElement);
  }

  protected chosen(choice: AddChoice): void {
    const ids = this.placementChosen().map((c) => c.personId);
    if (choice === 'placement') {
      this.placing.set(ids);
      this.focusLater('rm-placing');
    } else {
      this.placing.set([]);
      this.arrangementFor.set([...ids]);
      this.focusLater('la-child');
    }
  }

  protected cancelPlacing(): void {
    this.placing.set([]);
    this.focusLater('rm-add');
  }

  /** Increment 228 (B6): sent for approval, then the next-steps dialog; OK reloads the page. */
  protected placedOk(message: string): void {
    this.placing.set([]);
    this.placementPicked.set([]);
    this.nextSteps().open(
      message,
      this.codes.options('placement-reminder').map((o) => o.label),
    );
  }

  private focusLater(id: string): void {
    setTimeout(() => document.getElementById(id)?.focus());
  }

  private async run(work: () => Promise<string>): Promise<void> {
    this.problem.set(null);
    this.busy.set(true);
    try {
      this.changed.emit(await work());
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
