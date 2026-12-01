import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { CcwisApi } from '../../core/api/ccwis-api';
import type { ReportView } from '../../core/api/cps-types';
import { ageText, CodeLabels, personName } from '../../shared/labels';
import { personIdOf } from '../../shared/person-id';
import { RelationshipsComponent, type RelationshipSave } from '../../shared/relationships.component';

/**
 * CJAMS intake Relationship tab (increment 114): the shared Relationship tab over the people on the
 * report, starting from the first alleged victim.
 *
 * CPS-007 (client defects 2026-11): above it, every person on the report side by side in one grid
 * (a column per person, a row per person), so all the relationships can be read at once; the cards
 * below still record and change them.
 */
@Component({
  selector: 'ccwis-intake-relationships',
  imports: [RelationshipsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (people().length > 1) {
      <section class="matrix" aria-labelledby="rel-matrix-h">
        <h3 id="rel-matrix-h">All persons involved</h3>
        <p class="ds-hint" id="rel-matrix-hint">
          Each cell reads: the person in the row is the … of the person in the column.
        </p>
        <div class="table-wrap" tabindex="0" role="region" aria-labelledby="rel-matrix-h">
          <table class="ds-table" aria-describedby="rel-matrix-hint">
            <thead>
              <tr>
                <td></td>
                @for (c of people(); track c.personId) {
                  <th scope="col">
                    {{ c.name }}<span class="ds-muted small">{{ c.age }}</span>
                  </th>
                }
              </tr>
            </thead>
            <tbody>
              @for (r of people(); track r.personId) {
                <tr>
                  <th scope="row">
                    {{ r.name }}<span class="ds-muted small">{{ r.roles }}</span>
                  </th>
                  @for (c of people(); track c.personId) {
                    <td [class.self]="r.personId === c.personId">
                      @if (r.personId === c.personId) {
                        <span class="sr-only">Same person</span>
                      } @else {
                        {{ relation(r.personId, c.personId) || 'Unknown' }}
                      }
                    </td>
                  }
                </tr>
              }
            </tbody>
          </table>
        </div>
      </section>
    }
    <ccwis-relationships
      [people]="people()"
      [relationships]="report().relationships ?? []"
      [preferred]="preferred()"
      [editable]="editable()"
      [save]="save"
      fewPeopleHint="Add at least two people on Persons involved first."
      (changed)="changed.emit($event)"
    />
  `,
  styles: `
    .matrix {
      margin-bottom: var(--space-5);
    }
    .matrix h3 {
      margin: 0 0 var(--space-1);
    }
    .table-wrap {
      overflow-x: auto;
    }
    table {
      width: 100%;
      border-collapse: collapse;
    }
    th,
    td {
      padding: var(--space-2) var(--space-3);
      border: 1px solid var(--line);
      text-align: left;
      vertical-align: top;
      min-width: 8rem;
    }
    th span {
      display: block;
      font-weight: 400;
    }
    td.self {
      background: var(--bg-alt);
    }
    .small {
      font-size: var(--text-sm);
    }
  `,
})
export class IntakeRelationshipsComponent {
  private readonly api = inject(CcwisApi);
  private readonly codes = inject(CodeLabels);
  readonly report = input.required<ReportView>();
  readonly editable = input(false);
  readonly changed = output<string>();

  protected readonly people = computed(() =>
    this.report().participants.map((p) => ({
      personId: p.personId,
      name: personName(p.person),
      age: ageText(p.person?.birthDate),
      number: p.person ? personIdOf(p.person) : '',
      roles: p.roles.map((r) => this.codes.label('participant-role', r)).join(', '),
    })),
  );
  protected readonly preferred = computed(
    () => this.report().participants.find((p) => p.roles.includes('alleged-victim'))?.personId ?? null,
  );
  protected readonly save = (body: RelationshipSave) =>
    this.api.intakePost(`reports/${this.report().id}/relationships`, body);

  /** What the row person is to the column person ("Biological mother"), or '' when not recorded. */
  protected relation(rowId: string, colId: string): string {
    const rels = this.report().relationships ?? [];
    const asA = rels.find((x) => x.personAId === rowId && x.personBId === colId);
    if (asA) return asA.aToB;
    return rels.find((x) => x.personAId === colId && x.personBId === rowId)?.bToA ?? '';
  }
}
