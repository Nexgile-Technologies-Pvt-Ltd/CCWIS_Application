import {
  ChangeDetectionStrategy,
  Component,
  computed,
  type ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ConfirmDialogComponent, IconComponent } from '@ccwis/design/angular';
import type { RouteCaseWorker } from '../../../core/api/adoption-types';
import { CcwisApi } from '../../../core/api/ccwis-api';
import { toProblem } from '../../../core/api/api';

/** What the page shows once the adoption case exists (ADP4-34). */
export interface AdoptionCaseCreated {
  readonly adoptionCaseId: string;
  readonly caseNumber: string;
  readonly message: string;
}

/** ADP4-31: the confirmation, in generic words. */
export const CREATE_CASE_CONFIRM =
  'You have requested to break the link. An adoption case will now be created; all relevant case data ' +
  'will be copied into the new adoption case and a new client will be created. Do you want to proceed?';

/**
 * Increment 283 (ADP4-30, ADP4-31; decision Q2): "Create the adoption case". Route case lists the case
 * workers (name, case load, availability, zip code, type of worker, unit, total cases; the worker
 * may pick themselves) and the new client's name (the child's given name and the adoptive parent 1's
 * family name, editable). Assign asks to confirm; Yes creates the adoption case and the new client.
 */
@Component({
  selector: 'ccwis-route-adoption-case',
  imports: [FormsModule, ConfirmDialogComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './route-adoption-case.component.html',
  styleUrls: ['./planning-substep.css', './break-link.css'],
})
export class RouteAdoptionCaseComponent {
  private readonly api = inject(CcwisApi);
  readonly adoptionId = input.required<string>();
  readonly created = output<AdoptionCaseCreated>();
  readonly failed = output<unknown>();

  protected readonly workers = signal<readonly RouteCaseWorker[]>([]);
  protected readonly picked = signal('');
  protected readonly givenName = signal('');
  protected readonly familyName = signal('');
  protected readonly problem = signal('');
  protected readonly busy = signal(false);
  protected readonly confirmText = CREATE_CASE_CONFIRM;
  protected readonly ready = computed(
    () => !this.busy() && !!this.picked() && !!this.givenName().trim() && !!this.familyName().trim(),
  );
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly confirm = viewChild.required<ConfirmDialogComponent>('confirm');

  async open(): Promise<void> {
    this.problem.set('');
    this.picked.set('');
    const d = this.dialog().nativeElement;
    if (!d.open) d.showModal();
    try {
      const o = await this.api.caseworkGet<{
        workers: RouteCaseWorker[];
        newName: { givenName: string; familyName: string };
      }>(`adoptions/${this.adoptionId()}/break-link/route-options`);
      this.workers.set(o.workers);
      this.givenName.set(o.newName.givenName);
      this.familyName.set(o.newName.familyName);
    } catch (err) {
      this.problem.set(toProblem(err).message);
    }
  }

  protected close(): void {
    const d = this.dialog().nativeElement;
    if (d.open) d.close();
  }

  protected assign(): void {
    if (this.ready()) this.confirm().open();
  }

  /** YES on the confirmation: create the adoption case and the new client. */
  protected async proceed(): Promise<void> {
    this.busy.set(true);
    this.problem.set('');
    try {
      const out = await this.api.casework<AdoptionCaseCreated>(
        `adoptions/${this.adoptionId()}/break-link/adoption-case`,
        { workerId: this.picked(), givenName: this.givenName().trim(), familyName: this.familyName().trim() },
      );
      this.close();
      this.created.emit(out);
    } catch (err) {
      this.problem.set(toProblem(err).message);
      this.failed.emit(err);
    } finally {
      this.busy.set(false);
    }
  }
}
