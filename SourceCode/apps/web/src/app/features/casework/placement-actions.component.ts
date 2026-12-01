import { ChangeDetectionStrategy, Component, inject, input, output, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlertComponent, ConfirmDialogComponent, IconComponent, shortDate } from '@ccwis/design/angular';
import { CcwisApi, type PlacementExitOptions, type PlacementView } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels } from '../../shared/labels';
import { localInput, toIso } from './placement-form.component';
import { dateTimeIso } from './removal-workspace';
import { placementProblemLines } from './placement-entry';
import {
  COURT_PROMPT,
  type ExitField,
  type ExitForm,
  exitMaxOn,
  exitProblems,
  exitReasonsFor,
  exitTypeOf,
  PERMANENT_EXIT_CONFIRM,
} from './placement-exit';

export const PLACEMENT_ACTION_CODES = [
  'placement-exit-type',
  'placement-exit-reason',
  'transfer-agency',
] as const;

/**
 * Increment 176: the CJAMS placement row actions (Module Regression r32 ADD/EDIT/EXIT/VOID; FD 15
 * ¶196-197): exit, edit and void go to the supervisor; a returned placement is corrected and sent
 * again. A "Permanently Leaving Custody & Care" exit ends the removal once approved.
 */
@Component({
  selector: 'ccwis-placement-actions',
  imports: [IconComponent, FormsModule, AlertComponent, ConfirmDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './placement-actions.component.html',
  styleUrl: './removals-section.component.css',
})
export class PlacementActionsComponent {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly placement = input.required<PlacementView>();
  readonly canWork = input(false);
  /** Increment 184 (OOH-42): the child's open living arrangements (labels); a permanent exit waits for them. */
  readonly openArrangements = input<readonly string[]>([]);
  readonly changed = output<string>();
  /** Increment 266 (GAP2-31, GAP4-27): Yes on "update the legal information in the Court tab". */
  readonly courtRequested = output<void>();

  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly date = shortDate;
  protected readonly lines = placementProblemLines;
  protected readonly confirmText = PERMANENT_EXIT_CONFIRM;
  protected readonly courtText = COURT_PROMPT;
  /** Increment 243 (B6 "Exit"): End Date* and End Time* as two fields. Increment 266: luggage, least restrictive. */
  protected exit: ExitForm = {
    exitOn: localInput().slice(0, 10),
    exitTime: localInput().slice(11, 16),
    exitType: '',
    exitReason: '',
    comments: '',
    transferAgency: '',
    justification: '',
    luggage: '',
    luggageComments: '',
  };
  /** Increment 266: exit types with their reasons, today and the agreement start (loaded on open). */
  protected readonly options = signal<PlacementExitOptions | null>(null);
  /** Increment 266: the required-field messages, shown once Send has been tried. */
  protected readonly errors = signal<Partial<Record<ExitField, string>>>({});
  private readonly confirmDialog = viewChild<ConfirmDialogComponent>('confirmExit');
  private readonly courtDialog = viewChild<ConfirmDialogComponent>('courtPrompt');

  /** Increment 266: the Exit section opened: load its options once and pre-fill the explanation. */
  protected async openExit(open: boolean): Promise<void> {
    if (!open || this.options()) return;
    this.exit.justification ||= this.placement().justification ?? '';
    try {
      const o = await this.api.caseworkGet<PlacementExitOptions>(
        `placements/${this.placement().id}/exit-options`,
      );
      this.exit.justification ||= o.justification ?? '';
      this.options.set(o);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected reasonKeys(): string[] {
    const all = this.codes.options('placement-exit-reason').map((o) => o.key);
    return exitReasonsFor(this.options(), this.exit.exitType, all);
  }
  protected maxOn(): string | null {
    return exitMaxOn(this.options());
  }
  /** A new exit type keeps the reason only when the type offers it. */
  protected typeChanged(): void {
    if (!this.reasonKeys().includes(this.exit.exitReason)) this.exit.exitReason = '';
    this.recheck();
  }
  protected recheck(): void {
    if (Object.keys(this.errors()).length) this.errors.set(this.check());
  }
  private check() {
    const all = this.codes.options('placement-exit-reason').map((o) => o.key);
    return exitProblems(this.exit, this.options(), all);
  }

  /** Send for approval: required fields first; a type that ends the removal is confirmed (GAP2-31). */
  protected trySend(): void {
    const errors = this.check();
    this.errors.set(errors);
    if (Object.keys(errors).length) {
      const first = Object.keys(errors)[0];
      queueMicrotask(() => document.getElementById(`px-${first}-${this.placement().id}`)?.focus());
      return;
    }
    if (exitTypeOf(this.options(), this.exit.exitType)?.confirm) this.confirmDialog()?.open();
    else void this.requestExit();
  }
  protected change: { startAt: string; justification: string } | null = null;
  protected voidReason = '';

  protected editForm() {
    const p = this.placement();
    return (this.change ??= { startAt: localInput(p.startAt), justification: p.justification ?? '' });
  }

  protected canExit(p: PlacementView): boolean {
    return p.status === 'approved' && !p.endAt && !p.pendingAction;
  }
  protected canEdit(p: PlacementView): boolean {
    return ['returned', 'approved', 'ended'].includes(p.status) && !p.pendingAction;
  }
  protected canVoid(p: PlacementView): boolean {
    return ['approved', 'ended'].includes(p.status) && !p.pendingAction;
  }

  protected requestExit = async () => {
    const ends = exitTypeOf(this.options(), this.exit.exitType)?.endsRemoval ?? false;
    const sent = await this.run(async () => {
      const e = this.exit;
      await this.api.casework(`placements/${this.placement().id}/transitions/request-exit`, {
        exitAt: dateTimeIso(e.exitOn, e.exitTime),
        exitType: e.exitType,
        exitReason: e.exitReason,
        ...(e.comments.trim() ? { comments: e.comments } : {}),
        ...(e.transferAgency ? { transferAgency: e.transferAgency } : {}),
        ...(e.justification.trim() ? { justification: e.justification } : {}),
        ...(e.luggage
          ? {
              luggage: {
                had: e.luggage,
                ...(e.luggageComments.trim() ? { comments: e.luggageComments } : {}),
              },
            }
          : {}),
      });
      return 'Placement exit recorded successfully and sent for approval.';
    });
    // Increment 266 (GAP2-31, GAP4-27, ADP4-13): after a permanent exit, offer the Court tab.
    if (sent && ends) this.courtDialog()?.open();
  };

  protected goToCourt(): void {
    this.courtRequested.emit();
  }

  protected saveEdit = () =>
    this.run(async () => {
      const p = this.placement();
      const c = this.editForm();
      await this.api.caseworkPut(
        `placements/${p.id}`,
        {
          startAt: toIso(c.startAt),
          setting: p.setting,
          ...(c.justification.trim() ? { justification: c.justification } : {}),
          ...(p.location ? { location: p.location } : {}),
          ...(p.jurisdiction ? { jurisdiction: p.jurisdiction } : {}),
          ...(p.details ? { details: p.details } : {}),
        },
        p.version ?? 0,
      );
      this.change = null;
      return p.status === 'returned'
        ? 'Placement corrected. Send it again when ready.'
        : 'Placement change sent for approval.';
    });

  protected resubmit = () =>
    this.run(async () => {
      await this.api.casework(`placements/${this.placement().id}/transitions/resubmit`);
      return 'Placement sent again for approval.';
    });

  protected requestVoid = () =>
    this.run(async () => {
      await this.api.casework(`placements/${this.placement().id}/transitions/request-void`, {
        reason: this.voidReason,
      });
      this.voidReason = '';
      return 'Placement void sent for approval.';
    });

  private async run(work: () => Promise<string>): Promise<boolean> {
    this.problem.set(null);
    this.busy.set(true);
    try {
      this.changed.emit(await work());
      return true;
    } catch (err) {
      this.problem.set(toProblem(err));
      return false;
    } finally {
      this.busy.set(false);
    }
  }
}
