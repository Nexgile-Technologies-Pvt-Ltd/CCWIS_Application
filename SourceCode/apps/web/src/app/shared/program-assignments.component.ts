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
import { AlertComponent, IconComponent, shortDate } from '@ccwis/design/angular';
import { CcwisApi, type ProgramAssignment } from '../core/api/ccwis-api';
import type { ParentProgramPrompt, ProgramAssignmentSettings } from '../core/api/person-types';
import { agencyToday } from '../core/session/session.service';
import { type ApiProblem, toProblem } from '../core/api/api';
import { CodeLabels } from './labels';
import { ProgramAssignmentGridComponent } from './program-assignment-grid.component';
import {
  ProgramAssignmentAddDialogComponent,
  type SubAreaOption,
} from './program-assignment-add-dialog.component';

/**
 * Program assignments of the people on a case (increment 88; the program assignments on the person
 * card). A person with an open assignment is active; MOVE ends it and starts another program the
 * same day; END closes it with a reason. A person without one is inactive.
 *
 * Increment 234 (OOH-25; spec part B §B4, §B5):
 * - a grid (CPS/Case ID, primary program area, sub program area, start and end dates, reason for
 *   end, updated by, action) with MOVE, MOVE HISTORY and ADD ASSIGNMENT (the pop-up is
 *   `ProgramAssignmentAddDialogComponent`);
 * - areas only the system assigns (Out of Home, `person.program-area-entry`) are not offered;
 * - on a service case, after a child's removal is approved, each parent is offered the auxiliary
 *   program from the removal date; saving it makes the parent active in the household.
 */
@Component({
  selector: 'ccwis-program-assignments',
  imports: [
    FormsModule,
    AlertComponent,
    ProgramAssignmentGridComponent,
    IconComponent,
    ProgramAssignmentAddDialogComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="ds-card" aria-labelledby="pa-h">
      <header class="pa-head">
        <h2 id="pa-h">Program assignments</h2>
        <span class="ds-muted small">{{ current().length }} active · {{ inactive().length }} inactive</span>
        <div class="toolbar">
          @if (canWork()) {
            <button type="button" class="ds-btn small" [disabled]="!current().length" (click)="startMove()">
              <ds-icon name="arrow_forward" [size]="16" /> Move
            </button>
          }
          <button
            type="button"
            class="ds-btn small"
            [attr.aria-expanded]="showHistory()"
            aria-controls="pa-history"
            (click)="showHistory.set(!showHistory())"
          >
            <ds-icon name="history" [size]="16" /> Move history
          </button>
          @if (canWork()) {
            <button type="button" class="ds-btn primary small" (click)="addDialog().open()">
              <ds-icon name="add" [size]="16" /> Add assignment
            </button>
          }
        </div>
      </header>
      <div class="ds-card-body">
        <p class="sr-only" role="status">{{ saved() }}</p>
        @if (saved()) {
          <ds-alert type="success" heading="Saved"
            ><p>{{ saved() }}</p></ds-alert
          >
        }
        @if (problem(); as p) {
          <ds-alert type="error" heading="That did not work" [reference]="p.reference">
            <p>{{ p.message }}</p>
          </ds-alert>
        }
        @if (canWork() && prompts().length) {
          <ds-alert type="info" heading="Program assignment for the parents">
            <p>
              A child on this case was removed. Add each parent's program assignment from the removal date.
            </p>
            <ul class="prompts">
              @for (p of prompts(); track p.personId) {
                <li>
                  <span
                    >{{ p.givenName }} {{ p.familyName }}: {{ codes.label('program-area', p.programArea) }}
                    @if (p.subProgramArea) {
                      / {{ codes.label('sub-program-area', p.subProgramArea) }}
                    }
                    from {{ date(p.startOn) }}</span
                  >
                  <button type="button" class="ds-btn small" (click)="addDialog().open(p)">
                    <ds-icon name="add" [size]="16" /> Add assignment<span class="sr-only">
                      for {{ p.givenName }} {{ p.familyName }}</span
                    >
                  </button>
                </li>
              }
            </ul>
          </ds-alert>
        }
        <ccwis-program-assignment-grid
          name="Program assignments"
          [rows]="current()"
          [caseNumber]="caseNumber()"
          [actions]="true"
          [canWork]="canWork()"
          empty="No open program assignments."
          (picked)="pick($event.row, $event.mode)"
        />
        @if (showHistory()) {
          <div id="pa-history">
            <ccwis-program-assignment-grid
              name="Move history"
              [rows]="ended()"
              [caseNumber]="caseNumber()"
              empty="No ended or moved assignments."
            />
          </div>
        }
        @if (moving()) {
          <form class="pa-form" (ngSubmit)="apply()">
            <fieldset class="ds-form-group">
              <legend>
                <ds-icon name="flag" [size]="20" />
                @if (picked(); as a) {
                  {{ mode() === 'move' ? 'Move' : 'End' }} {{ a.givenName }} {{ a.familyName }}'s assignment
                } @else {
                  Move an assignment
                }
              </legend>
              @if (!picked()) {
                <div class="ds-field">
                  <label for="pa-which">Assignment</label>
                  <select
                    id="pa-which"
                    name="which"
                    [(ngModel)]="draft.assignmentId"
                    (ngModelChange)="choose($event)"
                  >
                    <option value="">Choose…</option>
                    @for (a of current(); track a.id) {
                      <option [value]="a.id">
                        {{ a.givenName }} {{ a.familyName }} ·
                        {{ codes.label('program-area', a.programArea) }}
                      </option>
                    }
                  </select>
                </div>
              }
              @if (mode() === 'move') {
                <div class="ds-field">
                  <label for="pa-area">Program area</label>
                  <select
                    id="pa-area"
                    name="area"
                    [(ngModel)]="draft.programArea"
                    (ngModelChange)="draft.subProgramArea = ''"
                  >
                    @for (o of areas(); track o.key) {
                      <option [value]="o.key">{{ o.label }}</option>
                    }
                  </select>
                </div>
                <div class="ds-field">
                  <label for="pa-sub"
                    >Sub program area
                    @if (subAreas(draft.programArea).length) {
                      <span class="ds-req">(required)</span>
                    }
                  </label>
                  <select id="pa-sub" name="sub" [(ngModel)]="draft.subProgramArea">
                    <option value="">Choose…</option>
                    @for (o of subAreas(draft.programArea); track o.key) {
                      <option [value]="o.key" [disabled]="o.disabled">{{ o.label }}</option>
                    }
                  </select>
                </div>
              } @else {
                <div class="ds-field">
                  <label for="pa-end">End date</label>
                  <input id="pa-end" name="end" type="date" [(ngModel)]="draft.endOn" required />
                </div>
                <div class="ds-field">
                  <label for="pa-reason">Reason</label>
                  <select id="pa-reason" name="reason" [(ngModel)]="draft.endReason" required>
                    <option value="">Choose…</option>
                    @for (o of codes.options('program-end-reason'); track o.key) {
                      <option [value]="o.key">{{ o.label }}</option>
                    }
                  </select>
                </div>
              }
              <div class="actions">
                <button type="submit" class="ds-btn primary small" [disabled]="busy() || !picked()">
                  {{ mode() === 'move' ? 'Move' : 'End assignment' }}
                </button>
                <button type="button" class="ds-btn small" (click)="cancelMove()">Cancel</button>
              </div>
            </fieldset>
          </form>
        }
      </div>
    </section>

    <ccwis-program-assignment-add-dialog
      [recordType]="recordType()"
      [recordId]="recordId()"
      [people]="people()"
      [current]="current()"
      [areas]="areas()"
      [subAreas]="subAreaFn"
      (saved)="added($event)"
    />
  `,
  styles: `
    .pa-head {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      align-items: center;
    }
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      margin-left: auto;
    }
    .prompts li {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem 0.5rem;
      align-items: center;
    }
    .prompts {
      list-style: none;
      margin: 0.5rem 0 0;
      padding: 0;
      display: grid;
      gap: 0.5rem;
    }
    .pa-form fieldset {
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
      padding: 0.5rem 0.75rem;
      margin: 0.5rem 0 0;
    }
    .actions {
      display: flex;
      gap: 0.5rem;
    }
  `,
})
export class ProgramAssignmentsComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly recordType = input.required<'investigation.case' | 'casework.service-case'>();
  readonly recordId = input.required<string>();
  /** Increment 234: the case number shown in the CPS/Case ID column. */
  readonly caseNumber = input('');
  /** The people on the case, so those without an open assignment can be listed as inactive. */
  readonly people = input<readonly { personId: string; name: string }[]>([]);
  readonly canWork = input(false);
  /** Increment 143: the people with an open assignment, after each load (the Persons groups use it). */
  readonly activeChanged = output<ReadonlySet<string>>();

  protected readonly rows = signal<ProgramAssignment[]>([]);
  protected readonly prompts = signal<ParentProgramPrompt[]>([]);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly saved = signal('');
  protected readonly busy = signal(false);
  protected readonly picked = signal<ProgramAssignment | null>(null);
  protected readonly moving = signal(false);
  protected readonly mode = signal<'move' | 'end'>('move');
  protected readonly showHistory = signal(false);
  protected readonly date = shortDate;
  protected draft = { assignmentId: '', programArea: '', subProgramArea: '', endOn: '', endReason: '' };
  protected readonly addDialog = viewChild.required(ProgramAssignmentAddDialogComponent);

  /** Increment 143: sub areas per program area; greyed-out ones are disabled. */
  private readonly settings = signal<ProgramAssignmentSettings | null>(null);
  protected subAreas(programArea: string): SubAreaOption[] {
    const s = this.settings()?.subAreas[programArea];
    if (!s) return [];
    return s.subAreas.map((key) => ({
      key,
      label: this.codes.label('sub-program-area', key),
      disabled: s.disabled.includes(key),
    }));
  }
  protected readonly subAreaFn = (programArea: string) => this.subAreas(programArea);
  /** Increment 234: the program areas a worker may choose (system-only ones left out). */
  protected readonly areas = computed(() => {
    const systemOnly = new Set(this.settings()?.systemOnly ?? []);
    return this.codes.options('program-area').filter((o) => !systemOnly.has(o.key));
  });

  protected readonly current = computed(() => this.rows().filter((r) => r.active));
  protected readonly ended = computed(() => this.rows().filter((r) => !r.active));
  protected readonly inactive = computed(() => {
    const active = new Set(this.current().map((r) => r.personId));
    return this.people().filter((p) => !active.has(p.personId));
  });

  async ngOnInit(): Promise<void> {
    await this.codes.load('program-area', 'sub-program-area', 'program-end-reason');
    this.settings.set(await this.api.programAssignmentSettings().catch(() => null));
    await this.load();
  }

  protected pick(a: ProgramAssignment, mode: 'move' | 'end'): void {
    this.mode.set(mode);
    this.draft = {
      assignmentId: a.id,
      programArea: a.programArea,
      subProgramArea: a.subProgramArea ?? '',
      endOn: agencyToday(),
      endReason: '',
    };
    this.picked.set(a);
    this.moving.set(true);
  }

  /** The toolbar MOVE: one open assignment moves at once; with several the worker chooses. */
  protected startMove(): void {
    const only = this.current().length === 1 ? this.current()[0] : undefined;
    if (only) return this.pick(only, 'move');
    this.mode.set('move');
    this.picked.set(null);
    this.draft = { assignmentId: '', programArea: '', subProgramArea: '', endOn: '', endReason: '' };
    this.moving.set(true);
  }

  protected choose(id: string): void {
    const a = this.current().find((r) => r.id === id) ?? null;
    this.picked.set(a);
    if (a) this.draft = { ...this.draft, programArea: a.programArea, subProgramArea: a.subProgramArea ?? '' };
  }

  protected cancelMove(): void {
    this.picked.set(null);
    this.moving.set(false);
  }

  protected async apply(): Promise<void> {
    const a = this.picked();
    if (!a) return;
    const move = this.mode() === 'move';
    const ok = await this.run(() =>
      move
        ? this.api.moveProgramAssignment(a.id, {
            programArea: this.draft.programArea,
            ...(this.draft.subProgramArea ? { subProgramArea: this.draft.subProgramArea } : {}),
          })
        : this.api.endProgramAssignment(a.id, { endOn: this.draft.endOn, endReason: this.draft.endReason }),
    );
    if (!ok) return;
    this.saved.set(move ? 'Program assignment moved.' : 'Program assignment ended.');
    this.cancelMove();
  }

  protected async added(name: string): Promise<void> {
    this.problem.set(null);
    this.saved.set(`Program assignment added for ${name || 'the person'}.`);
    await this.load();
  }

  private async load(): Promise<void> {
    try {
      const rows = await this.api.programAssignments(this.recordType(), this.recordId());
      this.rows.set(rows);
      this.activeChanged.emit(new Set(rows.filter((r) => r.active).map((r) => r.personId)));
      // Increment 234: the parents' program after a removal (service cases only).
      const prompted = this.recordType() === 'casework.service-case' && this.canWork();
      this.prompts.set(prompted ? await this.api.removalParentPrograms(this.recordId()).catch(() => []) : []);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  private async run(work: () => Promise<unknown>): Promise<boolean> {
    this.busy.set(true);
    this.problem.set(null);
    this.saved.set('');
    try {
      await work();
      await this.load();
      return true;
    } catch (err) {
      this.problem.set(toProblem(err));
      return false;
    } finally {
      this.busy.set(false);
    }
  }
}
