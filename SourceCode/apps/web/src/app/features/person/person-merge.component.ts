import {
  ChangeDetectionStrategy,
  Component,
  computed,
  type ElementRef,
  inject,
  input,
  type OnInit,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { shortDate } from '@ccwis/design/angular';
import { CcwisApi, type PersonMatch, type PersonMergeRow, type StaffRef } from '../../core/api/ccwis-api';
import { toProblem } from '../../core/api/api';
import { SessionService } from '../../core/session/session.service';
import { personIdOf } from '../../shared/person-id';

const STATUS: Record<string, string> = {
  requested: 'Waiting for approval',
  returned: 'Returned',
  merged: 'Merged',
  unmerged: 'Unmerged',
};

/**
 * Increment 158 (F5): the person page's "Duplicates and merges" tab. Possible duplicates from the
 * person matching rules; "Merge…" chooses which record survives and why. A supervisor or
 * administrator (person.person.merge) merges at once; a caseworker sends a request to a supervisor
 * through the approval inbox. The history lists every merge with what moved, and a merge can be
 * undone (Unmerge, with a reason).
 */
@Component({
  selector: 'ccwis-person-merge',
  imports: [FormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './person-merge.component.html',
  styleUrl: './person-merge.component.css',
})
export class PersonMergeComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly session = inject(SessionService);
  readonly personId = input.required<string>();
  readonly personName = input.required<string>();
  readonly personNumber = input.required<string>();
  /** A sealed or already merged record offers no merge. */
  readonly readOnly = input(false);
  /** Emits a message after a merge, request or unmerge (the page reloads). */
  readonly changed = output<string>();

  protected readonly date = shortDate;
  /** Increment 214 (Q8): the sequence Person ID. */
  protected readonly idOf = personIdOf;
  protected readonly statusLabel = (s: string) => STATUS[s] ?? s;
  protected readonly duplicates = signal<PersonMatch[] | null>(null);
  protected readonly history = signal<PersonMergeRow[]>([]);
  protected readonly loadProblem = signal('');
  protected readonly problem = signal('');
  protected readonly busy = signal(false);
  protected readonly supervisors = signal<StaffRef[]>([]);
  protected readonly candidate = signal<PersonMatch | null>(null);
  protected readonly unmerging = signal<PersonMergeRow | null>(null);
  protected readonly canMerge = computed(() => this.session.can('person.person.merge', 'use'));
  protected readonly canRequest = computed(
    () => !this.readOnly() && (this.canMerge() || this.session.can('person.person.use', 'use')),
  );
  protected survivor: 'this' | 'other' = 'this';
  protected reason = '';
  protected supervisorId = '';
  protected unmergeReason = '';
  private readonly mergeDialog = viewChild.required<ElementRef<HTMLDialogElement>>('mergeDialog');
  private readonly unmergeDialog = viewChild.required<ElementRef<HTMLDialogElement>>('unmergeDialog');

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  protected async load(): Promise<void> {
    try {
      const [dups, history] = await Promise.all([
        this.readOnly() ? Promise.resolve([]) : this.api.personDuplicates(this.personId()),
        this.api.personMerges(this.personId()),
      ]);
      this.duplicates.set(dups);
      this.history.set(history);
    } catch (err) {
      this.loadProblem.set(toProblem(err).message);
    }
  }

  protected movedText(m: PersonMergeRow): string {
    const by = new Map<string, { moved: number; retired: number }>();
    for (const x of m.moves) {
      const s = by.get(x.module) ?? { moved: 0, retired: 0 };
      by.set(x.module, { moved: s.moved + x.moved, retired: s.retired + x.retired });
    }
    return (
      [...by]
        .map(
          ([mod, s]) =>
            `${mod}: ${s.moved} moved${s.retired ? `, ${s.retired} duplicate${s.retired > 1 ? 's' : ''} retired` : ''}`,
        )
        .join('; ') || '—'
    );
  }

  protected async openMerge(c: PersonMatch): Promise<void> {
    this.candidate.set(c);
    this.survivor = 'this';
    this.reason = '';
    this.supervisorId = '';
    this.problem.set('');
    this.mergeDialog().nativeElement.showModal();
    if (!this.canMerge() && !this.supervisors().length)
      this.supervisors.set(await this.api.users('person.person.merge').catch(() => []));
  }

  protected closeMerge(): void {
    this.mergeDialog().nativeElement.close();
  }

  protected async submitMerge(): Promise<void> {
    const c = this.candidate();
    if (!c || !this.reason.trim()) {
      this.problem.set('Say why these records are the same person.');
      return;
    }
    const pair =
      this.survivor === 'this'
        ? { survivorId: this.personId(), mergedId: c.id }
        : { survivorId: c.id, mergedId: this.personId() };
    this.busy.set(true);
    this.problem.set('');
    try {
      if (this.canMerge()) await this.api.mergePersons({ ...pair, reason: this.reason.trim() });
      else
        await this.api.requestPersonMerge({
          ...pair,
          reason: this.reason.trim(),
          ...(this.supervisorId ? { supervisorId: this.supervisorId } : {}),
        });
      this.closeMerge();
      await this.load();
      this.changed.emit(
        this.canMerge() ? 'The records were merged.' : 'The merge request was sent for approval.',
      );
    } catch (err) {
      this.problem.set(toProblem(err).message);
    } finally {
      this.busy.set(false);
    }
  }

  protected openUnmerge(m: PersonMergeRow): void {
    this.unmerging.set(m);
    this.unmergeReason = '';
    this.problem.set('');
    this.unmergeDialog().nativeElement.showModal();
  }

  protected closeUnmerge(): void {
    this.unmergeDialog().nativeElement.close();
  }

  protected async submitUnmerge(): Promise<void> {
    const m = this.unmerging();
    if (!m || !this.unmergeReason.trim()) {
      this.problem.set('Say why the merge is being undone.');
      return;
    }
    this.busy.set(true);
    this.problem.set('');
    try {
      await this.api.unmergePersons(m, this.unmergeReason.trim());
      this.closeUnmerge();
      await this.load();
      this.changed.emit('The merge was undone. Both records are back as they were.');
    } catch (err) {
      this.problem.set(toProblem(err).message);
    } finally {
      this.busy.set(false);
    }
  }
}
