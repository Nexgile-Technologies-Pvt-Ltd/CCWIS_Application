import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  type OnInit,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlertComponent, AvatarComponent, IconComponent, shortDate } from '@ccwis/design/angular';
import { CcwisApi, type PersonMatch, type PersonSummary } from '../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../core/api/api';
import { ageText, CodeLabels } from './labels';
import { personIdOf } from './person-id';

/**
 * Find or add a person (prototype redesign "Find a person"): search before create; matches are
 * ranked with the fit score; creating a near-duplicate needs a recorded reason (ADR-0008).
 */
@Component({
  selector: 'ccwis-person-finder',
  imports: [FormsModule, AvatarComponent, AlertComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './person-finder.component.html',
  styleUrl: './person-finder.component.css',
})
export class PersonFinderComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);

  /** Sex options come from the one code table (Q31-3). */
  ngOnInit(): void {
    this.codes.load('sex', 'identifier-type').catch(() => undefined);
    // Increment 98: a quick person card starts the search with what the screener noted.
    const p = this.prefill();
    if (p) {
      this.q = {
        ...this.blank(),
        givenName: p.givenName,
        familyName: p.familyName,
        birthDate: p.birthDate ?? '',
      };
      void this.search();
    }
  }
  readonly prefill = input<{ givenName: string; familyName: string; birthDate: string | null } | null>(null);
  readonly chosen = output<PersonSummary>();
  /**
   * Increment 149 (CJAMS ADD NEW opens the full profile, video 1 f0012): with `fullProfile` the
   * finder does not create the person; it hands the search criteria to the page, which opens the
   * whole profile form and creates the person with it.
   */
  readonly fullProfile = input(false);
  readonly addNew = output<{
    givenName: string;
    familyName: string;
    birthDate: string | null;
    sex: string | null;
  }>();
  protected q = this.blank();
  protected sex = '';
  protected duplicateReason = '';
  protected readonly matches = signal<PersonMatch[] | null>(null);
  protected readonly needReason = signal('');
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly age = ageText;
  protected readonly date = shortDate;
  /** Increment 214 (Q8): the sequence Person ID. */
  protected readonly personId = personIdOf;

  protected async search(): Promise<void> {
    if (!this.q.familyName.trim()) return;
    this.problem.set(null);
    this.busy.set(true);
    try {
      this.matches.set(
        await this.api.searchPersons({
          givenName: this.q.givenName,
          familyName: this.q.familyName,
          ...(this.q.birthDate ? { birthDate: this.q.birthDate } : {}),
          ...(this.q.identifierType && this.q.identifierValue.trim()
            ? { identifierType: this.q.identifierType, identifierValue: this.q.identifierValue.trim() }
            : {}),
        }),
      );
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }

  protected use(p: PersonSummary): void {
    this.chosen.emit(p);
    this.reset();
  }

  protected async create(): Promise<void> {
    if (this.fullProfile()) {
      this.addNew.emit({
        givenName: this.q.givenName.trim(),
        familyName: this.q.familyName.trim(),
        birthDate: this.q.birthDate || null,
        sex: this.sex || null,
      });
      this.reset();
      return;
    }
    this.problem.set(null);
    this.busy.set(true);
    try {
      const p = await this.api.createPerson({
        givenName: this.q.givenName.trim(),
        familyName: this.q.familyName.trim(),
        ...(this.q.birthDate ? { birthDate: this.q.birthDate } : {}),
        ...(this.sex ? { sex: this.sex } : {}),
        ...(this.duplicateReason.trim() ? { duplicateReason: this.duplicateReason.trim() } : {}),
      });
      this.use(p);
    } catch (err) {
      const problem = toProblem(err);
      if (problem.status === 409) {
        // Increment 113: a close match exists. Say so where the worker is looking, and put the cursor
        // in the reason box so the next step is obvious.
        this.needReason.set(problem.details[0]?.message ?? problem.message);
        setTimeout(() => {
          const reason = document.getElementById('pf-reason');
          reason?.scrollIntoView({ block: 'center' });
          reason?.focus();
        });
      } else this.problem.set(problem);
    } finally {
      this.busy.set(false);
    }
  }

  private blank() {
    return { givenName: '', familyName: '', birthDate: '', identifierType: '', identifierValue: '' };
  }

  private reset(): void {
    this.q = this.blank();
    this.sex = '';
    this.duplicateReason = '';
    this.matches.set(null);
    this.needReason.set('');
  }
}
