import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { FormDefinition, FormResponse } from '@ccwis/engine-forms';
import { FormRendererComponent } from '@ccwis/design/angular';
import { CcwisApi, type CaseView } from '../../core/api/ccwis-api';
import { toProblem } from '../../core/api/api';
import { CodeLabels, personName } from '../../shared/labels';
import { ChangeHistoryComponent } from './change-history.component';
import { FindingDialogComponent } from './finding-dialog.component';

type Allegation = CaseView['allegations'][number];

/**
 * CJAMS "Investigation findings" tab (increments 90, 153; v1 @65m00s–68m12s): one panel per victim,
 * maltreatment type and alleged maltreator — the grid (Victim Name, Maltreatment Type, Alleged
 * Maltreator, Relationship to Maltreator, Findings, Action), the finding pop-up with its elements,
 * the panel's own explanation narratives and SAVE, and its audit grid.
 */
@Component({
  selector: 'ccwis-case-findings',
  imports: [FormRendererComponent, ChangeHistoryComponent, FindingDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './case-findings.component.html',
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    /* Phase 2: one card per allegation; a clear head band, the finding grid, then the explanations. */
    .panel {
      border: 1px solid var(--line);
      border-radius: var(--radius-card);
      background: var(--surface);
      margin-bottom: var(--space-4);
      overflow: hidden;
    }
    .panel > summary {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      min-height: 2.75rem;
      padding: var(--space-3) var(--space-4);
      font-weight: 700;
      line-height: 1.4;
      background: var(--surface-sunken);
      border-bottom: 1px solid var(--line-soft);
      cursor: pointer;
    }
    .panel:not([open]) > summary {
      border-bottom: 0;
    }
    .panel > summary:hover {
      background: var(--hover);
    }
    .panel > summary:focus-visible {
      outline: 2px solid var(--focus);
      outline-offset: -2px;
    }
    .panel-body {
      padding: var(--space-4);
      display: flex;
      flex-direction: column;
      gap: var(--space-4);
    }
    .table-wrap {
      position: relative;
      overflow-x: auto;
      max-width: 100%;
      border: 1px solid var(--line-soft);
      border-radius: var(--radius-md);
    }
    .table-wrap:focus-visible {
      outline: 2px solid var(--focus);
      outline-offset: 2px;
    }
    .table-wrap table {
      width: 100%;
      margin: 0;
    }
    .table-wrap th,
    .table-wrap td {
      padding: var(--space-2);
      vertical-align: middle;
    }
    .table-wrap td select {
      max-width: 100%;
    }
    .row-actions {
      display: flex;
      gap: var(--space-1);
    }
    .row-actions .ds-btn {
      white-space: nowrap;
    }
  `,
})
export class CaseFindingsComponent {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly case = input.required<CaseView>();
  readonly canWork = input(false);
  readonly changed = output<string>();

  protected readonly explanations = signal<FormDefinition | null>(null);
  protected readonly problem = signal('');
  protected readonly busy = signal(false);
  private readonly dialog = viewChild.required(FindingDialogComponent);
  protected readonly ff = computed(() => this.case().findingForms);

  constructor() {
    effect(() => {
      const key = this.ff()?.explanations.formKey;
      if (key && this.explanations()?.key !== key)
        void this.api.form(key).then(
          (f) => this.explanations.set(f.definition),
          (err: unknown) => this.problem.set(toProblem(err).message),
        );
    });
  }

  protected person(personId: string | null) {
    return this.case().participants.find((p) => p.personId === personId)?.person ?? null;
  }

  protected who(personId: string | null): string {
    return personName(this.person(personId));
  }

  /** What the victim is to the alleged maltreator ("Biological Child"), from the recorded relationships. */
  protected relationship(a: Allegation): string {
    const v = a.victimPersonId;
    const m = a.maltreatorPersonId;
    for (const r of this.case().relationships) {
      if (r.personAId === v && r.personBId === m)
        return r.aToB ?? this.codes.label('relationship-type', r.type);
      if (r.personAId === m && r.personBId === v && r.bToA) return r.bToA;
    }
    return 'Not recorded';
  }

  protected formKeyFor(a: Allegation, finding: string): string {
    return this.ff()?.choices?.[a.id]?.[finding] ?? '';
  }

  /** CJAMS: choosing a finding opens its pop-up; nothing changes until SAVE. */
  protected choose(a: Allegation, event: Event): void {
    const select = event.target as HTMLSelectElement;
    const finding = select.value;
    select.value = a.finding?.finding ?? '';
    if (finding) this.openDialog(a, finding, false);
  }

  protected openDialog(a: Allegation, finding: string, readOnly: boolean): void {
    const victim = this.person(a.victimPersonId);
    const sameFinding = a.finding?.finding === finding;
    void this.dialog().open({
      caseId: this.case().id,
      version: this.case().version,
      allegationId: a.id,
      type: a.type,
      finding,
      victimName: personName(victim),
      victimBirthDate: victim?.birthDate ?? null,
      formKey: this.formKeyFor(a, finding),
      answers: sameFinding ? (this.ff()?.elements[a.id]?.answers ?? null) : null,
      readOnly,
    });
  }

  protected async saveExplanations(allegationId: string, answers: FormResponse): Promise<void> {
    this.busy.set(true);
    this.problem.set('');
    try {
      const c = this.case();
      await this.api.putCase(c.id, `findings/${allegationId}/explanations`, { answers }, c.version);
      this.changed.emit('Investigation findings saved successfully!');
    } catch (err) {
      const p = toProblem(err);
      this.problem.set([p.message, ...p.details.map((x) => x.message)].join(' '));
    } finally {
      this.busy.set(false);
    }
  }
}
