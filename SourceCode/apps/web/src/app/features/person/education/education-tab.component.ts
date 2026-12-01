import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  type OnInit,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IconComponent, shortDate } from '@ccwis/design/angular';
import { CcwisApi } from '../../../core/api/ccwis-api';
import { toProblem } from '../../../core/api/api';
import type { ProfileSection } from '../../../core/api/person-types';
import { CodeLabels } from '../../../shared/labels';
import { PersonRecordsComponent } from '../person-records.component';
import { EDUCATION_TABLES, type SchoolEntry } from './education-draft';
import { EducationFormComponent } from './education-form.component';

/**
 * The CJAMS Education tab (increment 155; video 1 f0094, f0105; video 3 f0086, f0092): Education
 * Details as school cards (school, current grade, start and end date, Edit, Delete) with "+ Add New
 * Education Info", then the Accomplishments and Academic Test Info panels (configured records).
 */
@Component({
  selector: 'ccwis-education-tab',
  imports: [IconComponent, FormsModule, EducationFormComponent, PersonRecordsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="ds-card ds-banded section" aria-labelledby="edu-h">
      <header><h2 id="edu-h">Education details</h2></header>
      <div class="ds-card-body ds-stack">
        @if (problem(); as e) {
          <p class="ds-error" role="alert">{{ e }}</p>
        }
        @if (section().restricted) {
          <p class="ds-muted">You do not have access to education records.</p>
        } @else if (editing(); as which) {
          <ccwis-education-form
            [personId]="personId()"
            [item]="which === 'new' ? null : current()"
            [schools]="schools()"
            (changed)="saved($event)"
            (created)="created = $event"
            (cancelled)="editing.set(null)"
          />
        } @else {
          <ul class="cards">
            @for (r of items(); track r['id']) {
              <li class="ds-card school">
                <h3>{{ r['school'] }}</h3>
                <dl>
                  <dt>Current grade</dt>
                  <dd>
                    {{
                      r['currentGrade']
                        ? codes.label('education-level', $any(r['currentGrade']))
                        : r['grade'] || '—'
                    }}
                  </dd>
                  <dt>Start date</dt>
                  <dd>{{ r['fromOn'] ? date($any(r['fromOn'])) : '—' }}</dd>
                  <dt>End date</dt>
                  <dd>{{ r['toOn'] ? date($any(r['toOn'])) : '--NA--' }}</dd>
                </dl>
                @if (canEdit()) {
                  <div class="row">
                    <button type="button" class="ds-btn small" (click)="editing.set($any(r['id']))">
                      Edit<span class="sr-only"> {{ r['school'] }}</span>
                    </button>
                    <button type="button" class="ds-btn small danger" (click)="removing.set($any(r['id']))">
                      Delete<span class="sr-only"> {{ r['school'] }}</span>
                    </button>
                  </div>
                }
                @if (removing() === r['id']) {
                  <form class="remove" (ngSubmit)="remove($any(r['id']))">
                    <div class="ds-field">
                      <label [for]="'edu-rm-' + r['id']"
                        >Why delete it <span class="ds-req">(required)</span></label
                      >
                      <input [id]="'edu-rm-' + r['id']" name="reason" [(ngModel)]="reason" />
                    </div>
                    <div class="row">
                      <button
                        type="submit"
                        class="ds-btn small danger"
                        [disabled]="busy() || reason.trim().length < 5"
                      >
                        Delete
                      </button>
                      <button type="button" class="ds-btn small" (click)="removing.set(null)">Keep it</button>
                    </div>
                  </form>
                }
              </li>
            }
            @if (canEdit()) {
              <li class="ds-card add">
                <button type="button" class="ds-btn" (click)="editing.set('new')">
                  <ds-icon name="add" [size]="18" /> Add new education info
                </button>
              </li>
            } @else if (!items().length) {
              <li class="ds-muted">None recorded.</li>
            }
          </ul>
        }
      </div>
    </section>
    <ccwis-person-records
      [personId]="personId()"
      kind="education-accomplishment"
      title="Accomplishments"
      [canEdit]="canEdit()"
    />
    <ccwis-person-records
      [personId]="personId()"
      kind="education-academic-test"
      title="Academic test info"
      [canEdit]="canEdit()"
    />
  `,
  styles: `
    .cards {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 16rem), 1fr));
      gap: 1rem;
    }
    .school,
    .add {
      padding: 0.75rem 1rem;
      margin: 0;
    }
    .add {
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 8rem;
    }
    h3 {
      margin: 0 0 0.5rem;
      font-size: 1.1rem;
    }
    dl {
      display: grid;
      grid-template-columns: auto 1fr;
      gap: 0.25rem 0.75rem;
      margin: 0 0 0.5rem;
    }
    dt {
      font-weight: 700;
    }
    dd {
      margin: 0;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    .section {
      margin-top: 1rem;
    }
  `,
})
export class EducationTabComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly personId = input.required<string>();
  readonly section = input.required<ProfileSection>();
  readonly canEdit = input(false);
  readonly changed = output<string>();

  protected readonly schools = signal<SchoolEntry[]>([]);
  protected readonly editing = signal<string | null>(null);
  protected readonly removing = signal<string | null>(null);
  protected readonly problem = signal('');
  protected readonly busy = signal(false);
  protected readonly date = shortDate;
  protected reason = '';
  /** CW-ASMT-004: the id of a record the form has just created (set before its "changed"). */
  protected created: string | null = null;
  protected readonly items = computed(() => this.section().items as Record<string, unknown>[]);
  protected readonly current = computed(() => this.items().find((i) => i['id'] === this.editing()) ?? null);

  async ngOnInit(): Promise<void> {
    try {
      await Promise.all([
        this.codes.load(...EDUCATION_TABLES),
        this.api.getPath<SchoolEntry[]>('person/school-directory').then((s) => this.schools.set(s)),
      ]);
    } catch (err) {
      this.problem.set(toProblem(err).message);
    }
  }

  /** The toast "Education Details Saved Successfully" (increment 248, B8) and back to the cards. */
  protected saved(message: string): void {
    // CW-ASMT-004 (client): a new record stays open once saved, so the BID and alerts can be added.
    const created = this.created;
    this.created = null;
    this.editing.set(created);
    this.changed.emit(message);
  }

  protected async remove(id: string): Promise<void> {
    this.busy.set(true);
    this.problem.set('');
    try {
      await this.api.personPost(this.personId(), `sections/education/${id}/remove`, { reason: this.reason });
      this.removing.set(null);
      this.reason = '';
      this.changed.emit('Education record deleted.');
    } catch (err) {
      this.problem.set(toProblem(err).message);
    } finally {
      this.busy.set(false);
    }
  }
}
