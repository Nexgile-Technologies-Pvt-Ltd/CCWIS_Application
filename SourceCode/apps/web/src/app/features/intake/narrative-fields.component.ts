import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { shortDateTime } from '@ccwis/design/angular';
import { CcwisApi, type ReportView } from '../../core/api/ccwis-api';
import { RichTextComponent } from '../../shared/rich-text.component';
import type { blankForm } from './intake-wizard-form';

/** Increment 190 (KIN-14): how long after the last keystroke the narrative saves itself. */
export const NARRATIVE_AUTOSAVE_MS = 4_000;

/**
 * Increment 148 (CJAMS intake Narrative tab, videos 1 and 3): the narrative as rich text with
 * "Narrative last updated time", then the "History Clearance Information" box, required where the
 * purpose requires it (intake.purpose-fields: CPS and request for services). The fields belong to
 * the wizard's form; the step that holds them saves them.
 *
 * Increment 190 (KIN-14; CJAMS Kinship suite r16 "Validate Auto Save in Narrative tab"): a few
 * seconds after the worker stops typing, the narrative and the History Clearance Information save
 * themselves with the report's version (If-Match), the stamp shows when, and `autoSaved` tells the
 * wizard to reload the report (its edits are kept). A failed auto-save says so and leaves the
 * step's own Save button to retry.
 */
@Component({
  selector: 'ccwis-narrative-fields',
  imports: [RichTextComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let f = form();
    @if (show() !== 'history') {
      <ccwis-rich-text
        id="narrative"
        [label]="label()"
        [required]="true"
        hint="Use the reporter's words. Synthetic data only in this environment."
        [value]="f.narrativeHtml"
        (valueChange)="set('narrativeHtml', $event)"
      />
      <p class="ds-muted small stamp">
        Narrative last updated: {{ updated() }}
        <span class="autosave" role="status" aria-live="polite">{{ autosaveState() }}</span>
      </p>
    }
    @if (show() !== 'narrative') {
      <ccwis-rich-text
        id="history-clearance-info"
        label="History Clearance Information"
        [required]="report().purposeFields?.historyClearanceRequired ?? false"
        hint="The family's prior CPS and service history found in the history clearance."
        [value]="f.historyClearanceInfo"
        (valueChange)="set('historyClearanceInfo', $event)"
      />
      @if (show() === 'history') {
        <p class="ds-muted small" role="status" aria-live="polite">{{ autosaveState() }}</p>
      }
    }
  `,
  styles: `
    .stamp {
      margin: -0.5rem 0 1rem;
    }
    .autosave {
      margin-left: 0.5rem;
    }
  `,
})
export class NarrativeFieldsComponent {
  private readonly api = inject(CcwisApi);
  readonly report = input.required<ReportView>();
  readonly form = input.required<ReturnType<typeof blankForm>>();
  readonly label = input('What the reporter described');
  /**
   * CPS-008 / CPS-022 (client defects 2026-11): the narrative sits on Report details (or the request
   * step) and the History Clearance Information on the History clearance tab; 'all' shows both.
   */
  readonly show = input<'all' | 'narrative' | 'history'>('all');
  /** Increment 190: off where the narrative is not the worker's to save (default on). */
  readonly autosave = input(true);
  /** Increment 190: an auto-save went through; the wizard reloads the report. */
  readonly autoSaved = output<void>();

  protected readonly autosaveState = signal('');
  private timer: ReturnType<typeof setTimeout> | null = null;
  private saving = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      if (this.timer) clearTimeout(this.timer);
    });
  }

  /** The form is the wizard's plain object (edited in place, like the reporter fields). */
  protected set(field: 'narrativeHtml' | 'historyClearanceInfo', html: string): void {
    if (this.form()[field] === html) return;
    this.form()[field] = html;
    if (!this.autosave()) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.save(), NARRATIVE_AUTOSAVE_MS);
  }

  protected readonly updated = computed(() => {
    const at = this.report().narrativeUpdatedAt;
    return at ? shortDateTime(at) : 'not saved yet';
  });

  private async save(): Promise<void> {
    this.timer = null;
    const r = this.report();
    const f = this.form();
    const unchanged =
      (f.narrativeHtml || null) === (r.narrativeHtml ?? null) &&
      (f.historyClearanceInfo || null) === (r.historyClearanceInfo ?? null);
    // The narrative is required on submit; an empty narrative does not block saving the history box.
    if (this.saving || unchanged || (!f.narrativeHtml && this.show() !== 'history')) return;
    this.saving = true;
    try {
      await this.api.updateReport(r, {
        narrativeHtml: f.narrativeHtml || null,
        historyClearanceInfo: f.historyClearanceInfo || null,
      });
      this.autosaveState.set('Auto-saved.');
      this.autoSaved.emit();
    } catch {
      this.autosaveState.set('Not auto-saved: use Save to keep your changes.');
    } finally {
      this.saving = false;
    }
  }
}
