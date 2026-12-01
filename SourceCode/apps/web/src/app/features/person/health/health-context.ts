import { computed, inject, Injectable, signal } from '@angular/core';
import { CcwisApi } from '../../../core/api/ccwis-api';
import type { OutOfHomeHistory } from '../../../core/api/person-card-types';
import type { OohRequirementItem } from '../../../core/api/ooh-types';
import { SessionService } from '../../../core/session/session.service';

/** Removal statuses of a child who is in out-of-home care now. */
const IN_CARE = ['in-care', 'exit-requested'];

/**
 * Video 10 validation (216–218): what the Health sub-sections need from out-of-home care, read once
 * per profile: the child's current removal (increment 213's out-of-home history, only the cases the
 * viewer may read) and its checklists (increment 233). The insurance grid adds Medical Assistance
 * for a child in care, Examination shows the out-of-home exam schedule and its alerts, and the
 * Health Passport lists the case's answers. Nothing is shown when there is no source.
 */
@Injectable()
export class HealthOutOfHome {
  private readonly api = inject(CcwisApi);
  private readonly session = inject(SessionService);
  readonly history = signal<OutOfHomeHistory | null>(null);
  readonly exams = signal<readonly OohRequirementItem[] | null>(null);
  readonly examsProblem = signal('');
  private loadedFor = '';

  /** The removal the child is in care under now, if any. */
  readonly current = computed(
    () => this.history()?.removals.find((r) => !r.exitAt && IN_CARE.includes(r.status)) ?? null,
  );

  /** Reads the checklists again (an exam or medication was just saved, so an item may have ticked). */
  reload(personId: string): Promise<void> {
    this.loadedFor = '';
    return this.load(personId);
  }

  async load(personId: string): Promise<void> {
    if (this.loadedFor === personId) return;
    this.loadedFor = personId;
    this.history.set(null);
    this.exams.set(null);
    if (!this.session.can('person.person.read', 'read')) return;
    try {
      this.history.set(await this.api.outOfHomeHistory(personId));
    } catch {
      return; // No access to the cases: the out-of-home parts are not drawn.
    }
    const r = this.current();
    if (!r || !this.session.can('casework.case.read', 'read')) return;
    try {
      const view = await this.api.oohRequirements(r.caseId, personId);
      const child = view.children.find((c) => c.childPersonId === personId);
      const all = child
        ? [...child.checklists.entry, ...child.checklists.first60, ...child.checklists.ongoing]
        : [];
      this.exams.set(all.filter((i) => i.link === 'person/health' && /exam|physical/i.test(i.item)));
    } catch (err) {
      this.examsProblem.set(err instanceof Error ? err.message : 'The out-of-home checklist did not load.');
    }
  }
}
