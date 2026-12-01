import {
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IconComponent } from '@ccwis/design/angular';
import { CcwisApi, type DisabilityDetail } from '../../core/api/ccwis-api';
import { toProblem } from '../../core/api/api';
import { CodeLabels } from '../../shared/labels';
import {
  disabilityBody,
  missingDisability,
  NONE_APPLY,
  type RemovalFormModel,
  resetNeedsConfirm,
  resetToNo,
  SELECT_DISABILITY,
  type Ynu,
} from './removal-form-model';

const ANSWERS: readonly (readonly [Exclude<Ynu, ''>, string])[] = [
  ['yes', 'Yes'],
  ['no', 'No'],
  ['unknown', 'Unknown'],
];

/**
 * Increment 242 (spec part B, B4; OOH-21): the removal form's Disability Details band.
 *
 * - GET HISTORY fills the answers from the child's profile (Health: Disabilities/Special Needs).
 * - "Does the child have a health, behavioral, or mental health condition diagnosed?": Select
 *   Disability, or Exam or assessment conducted and none of the conditions apply (code table
 *   `disability-diagnosed`). Choosing "none apply" while an item is Yes or Unknown asks the
 *   confirmation (CANCEL / YES) before every item is reset to No.
 * - "Please answer all the questions below.": each item (code table `afcars-condition`) is Yes, No
 *   or Unknown; a Yes asks when it started (the 176 detail fields).
 * - Its own Save writes the answers to the profile for each chosen child and shows "Disabilities
 *   Saved successfully". The answers are also saved with the removal.
 *
 * Every instruction, message and confirmation is code table `removal-form-text`.
 */
@Component({
  selector: 'ccwis-removal-disability-band',
  imports: [FormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './removal-disability-band.component.html',
  styleUrl: './removals-section.component.css',
})
export class RemovalDisabilityBandComponent {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly form = input.required<RemovalFormModel>();
  readonly caseId = input.required<string>();
  /** The children the removal is for; the band saves to each one's profile. */
  readonly childIds = input<readonly string[]>([]);
  /** The family worker on an open case. */
  readonly canSave = input(false);

  protected readonly answers = ANSWERS;
  protected readonly selectDisability = SELECT_DISABILITY;
  protected readonly status = signal('');
  protected readonly error = signal('');
  protected readonly busy = signal(false);
  private readonly confirm = viewChild.required<ElementRef<HTMLDialogElement>>('confirm');
  /** The diagnosed answer before "none apply" was chosen (CANCEL puts it back). */
  private previous = '';

  protected text(key: string): string {
    return this.codes.label('removal-form-text', key);
  }

  protected conditionKeys(): string[] {
    return this.codes.options('afcars-condition').map((o) => o.key);
  }

  protected detail(key: string): DisabilityDetail {
    return (this.form().details[key] ??= { status: 'existing' });
  }

  /** The diagnosed answer changed: "none apply" resets the items, after the confirmation if needed. */
  protected setDiagnosed(value: string): void {
    const f = this.form();
    const before = f.diagnosed;
    f.diagnosed = value;
    if (value !== NONE_APPLY) return;
    if (!resetNeedsConfirm(f)) {
      resetToNo(f, this.conditionKeys());
      return;
    }
    this.previous = before;
    this.confirm().nativeElement.showModal();
  }

  protected confirmReset(yes: boolean): void {
    const f = this.form();
    if (yes) resetToNo(f, this.conditionKeys());
    else f.diagnosed = this.previous;
    this.confirm().nativeElement.close();
    setTimeout(() => document.getElementById(`rf-dx-${f.diagnosed || 'first'}`)?.focus());
  }

  /** A Yes or Unknown under "none apply" means the child has something to select. */
  protected itemChanged(answer: Ynu): void {
    const f = this.form();
    if (answer !== 'no' && f.diagnosed === NONE_APPLY) f.diagnosed = SELECT_DISABILITY;
  }

  /** GET HISTORY: the answers the profile gives (one child at a time). */
  protected async history(): Promise<void> {
    const [child] = this.childIds();
    if (!child) return;
    await this.work(async () => {
      const got = await this.api.caseworkGet<{ diagnosed: string | null; conditions: Record<string, Ynu> }>(
        `cases/${this.caseId()}/children/${child}/disabilities`,
      );
      const f = this.form();
      f.diagnosed = got.diagnosed ?? '';
      f.conditions = { ...got.conditions };
      this.status.set('Answers filled in from the profile.');
    });
  }

  protected async save(): Promise<void> {
    const f = this.form();
    if (missingDisability(f, this.conditionKeys()).length) {
      this.status.set('');
      this.error.set(this.text('required-field'));
      return;
    }
    await this.work(async () => {
      for (const child of this.childIds())
        await this.api.putPath(
          `casework/cases/${this.caseId()}/children/${child}/disabilities`,
          disabilityBody(f),
          0,
        );
      this.status.set(this.text('disabilities-saved'));
    });
  }

  private async work(run: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    this.status.set('');
    try {
      await run();
    } catch (err) {
      this.error.set(toProblem(err).message);
    } finally {
      this.busy.set(false);
    }
  }
}
