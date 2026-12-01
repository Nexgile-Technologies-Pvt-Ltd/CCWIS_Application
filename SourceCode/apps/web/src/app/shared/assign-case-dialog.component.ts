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
import { CcwisApi, type AssignOptionsView } from '../core/api/ccwis-api';
import { toProblem } from '../core/api/api';
import { CodeLabels } from './labels';

type Kind = 'investigation' | 'service';

/**
 * Increment 145 (CJAMS "Assign Case" / "Assign Service Case" after "Intake Approved Successfully",
 * v1 f0072 and v3 f0060): the new case's number, a unit filter (the approver's unit first), Workers
 * and Supervisors tabs, a grid with a responsibility per checked worker, the case load, availability,
 * zip code, type of worker, unit and total cases, and the Program Area and Sub Area (editable for a
 * service case, from the pathway for a CPS case). ASSIGN LATER (or ×) keeps the case with the
 * approving supervisor.
 */
@Component({
  selector: 'ccwis-assign-case-dialog',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './assign-case-dialog.component.html',
  styleUrl: './assign-case-dialog.component.css',
})
export class AssignCaseDialogComponent {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  /** Emits the message for the page once the case is assigned or kept. */
  readonly done = output<string>();
  /** Increment 165: false when opened from the workload view (no "Intake Approved" banner). */
  readonly afterApproval = input(true);

  /**
   * Increment 182 (re-walk): the dialog is in the page from the start; its "Intake Approved
   * Successfully." status was read out after a Return or a Screen out too. Shown only while open.
   */
  protected readonly opened = signal(false);
  protected readonly kind = signal<Kind>('investigation');
  private caseId = '';
  protected readonly options = signal<AssignOptionsView | null>(null);
  protected readonly problem = signal('');
  protected readonly busy = signal(false);
  protected readonly tab = signal<'workers' | 'supervisors'>('workers');
  protected readonly unit = signal('');
  /** Checked workers and their responsibility ('' until chosen). */
  protected readonly picked = signal<Record<string, string>>({});
  protected readonly supervisorId = signal('');
  protected readonly programArea = signal('');
  protected readonly subProgramArea = signal('');
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  /**
   * Increment 246 (out-of-home part B, B1): a service case routed from the assign inbox (or moved
   * from the workload view) is "Route Service Case"; right after an intake approval it stays
   * "Assign Service Case".
   */
  protected readonly title = computed(() =>
    this.kind() !== 'service'
      ? 'Assign Case'
      : this.afterApproval()
        ? 'Assign Service Case'
        : 'Route Service Case',
  );
  protected readonly created = computed(() =>
    this.kind() === 'service' ? 'Created Service Case #:' : 'Created Case #:',
  );
  protected readonly workers = computed(() => this.inUnit(this.options()?.workers ?? []));
  protected readonly supervisors = computed(() => this.inUnit(this.options()?.supervisors ?? []));
  /** Increment 175: the case's list where the server sends one (CJAMS: Administrative, Child, Family). */
  protected readonly responsibilities = computed(() => {
    const offered = this.options()?.responsibilities;
    return this.codes
      .options('assignment-responsibility')
      .filter((o) => o.key !== 'supervisor' && (!offered || offered.includes(o.key)));
  });
  protected readonly subAreas = computed(() => {
    const o = this.options();
    const listed = o?.programAreas?.find((a) => a.key === this.programArea())?.subAreas;
    return listed ?? (o?.subProgramArea ? [o.subProgramArea] : []);
  });
  protected readonly ready = computed(() => {
    if (this.busy() || !this.programArea() || !this.subProgramArea()) return false;
    if (this.tab() === 'supervisors') return Boolean(this.supervisorId());
    const rows = Object.values(this.picked());
    return rows.length > 0 && rows.every(Boolean);
  });

  /** CPS-034: the case's name beside its number, when the opener knows it (the intake's name). */
  protected readonly caseName = signal('');

  async open(kind: Kind, caseId: string, caseName = ''): Promise<void> {
    this.kind.set(kind);
    this.caseName.set(caseName);
    this.caseId = caseId;
    this.reset();
    this.dialog().nativeElement.showModal();
    this.opened.set(true);
    try {
      await this.codes.load('assignment-responsibility', 'program-area', 'sub-program-area');
      const o = await this.api.assignOptions(kind, caseId);
      this.options.set(o);
      this.unit.set(o.defaultUnitId ?? '');
      this.programArea.set(o.programArea);
      this.subProgramArea.set(o.subProgramArea ?? '');
    } catch (err) {
      this.problem.set(toProblem(err).message);
    }
  }

  protected toggle(id: string, checked: boolean): void {
    const next = { ...this.picked() };
    if (checked) next[id] = next[id] ?? '';
    else delete next[id];
    this.picked.set(next);
  }

  protected setResponsibility(id: string, value: string): void {
    this.picked.set({ ...this.picked(), [id]: value });
  }

  protected areaChanged(area: string): void {
    this.programArea.set(area);
    const listed = this.options()?.programAreas?.find((a) => a.key === area)?.subAreas ?? [];
    if (!listed.includes(this.subProgramArea())) this.subProgramArea.set(listed[0] ?? '');
  }

  protected async assign(): Promise<void> {
    if (!this.ready()) return;
    this.busy.set(true);
    this.problem.set('');
    try {
      const program =
        this.kind() === 'service'
          ? { programArea: this.programArea(), subProgramArea: this.subProgramArea() }
          : {};
      await this.api.assignTeam(this.kind(), this.caseId, {
        ...program,
        ...(this.tab() === 'supervisors'
          ? { supervisorId: this.supervisorId() }
          : {
              workers: Object.entries(this.picked()).map(([userId, responsibility]) => ({
                userId,
                responsibility,
              })),
            }),
      });
      this.dialog().nativeElement.close();
      // CJAMS toasts (v1 f0073, v3 f0061).
      this.done.emit(
        this.kind() === 'service' ? 'Service Case assigned successfully!' : 'Case assigned successfully!',
      );
    } catch (err) {
      this.problem.set(toProblem(err).message);
    } finally {
      this.busy.set(false);
    }
  }

  /** ASSIGN LATER, × or Esc: the case stays with the approving supervisor (to be assigned). */
  protected later(event?: Event): void {
    event?.preventDefault();
    if (this.busy()) return;
    this.dialog().nativeElement.close();
    const n = this.options()?.caseNumber;
    // Increment 175 (CJAMS Kinship Navigator document): the service case is the supervisor's meanwhile.
    const waits =
      `Case ${n ? n + ' ' : ''}waits with you to be assigned.` +
      (this.kind() === 'service'
        ? ' Until this case is assigned to a worker, the case will be assigned to you the supervisor.'
        : '');
    this.done.emit(this.afterApproval() ? `Intake approved. ${waits}` : waits);
  }

  private inUnit<T extends { homeUnitId: string | null }>(rows: readonly T[]): readonly T[] {
    return this.unit() ? rows.filter((r) => r.homeUnitId === this.unit()) : rows;
  }

  private reset(): void {
    this.options.set(null);
    this.problem.set('');
    this.tab.set('workers');
    this.picked.set({});
    this.supervisorId.set('');
  }
}
