import {
  ChangeDetectionStrategy,
  Component,
  contentChild,
  effect,
  inject,
  input,
  signal,
  TemplateRef,
  untracked,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { CcwisApi, type PersonCardFacts, type PersonsSection } from '../core/api/ccwis-api';
import { SessionService } from '../core/session/session.service';
import { PersonCardComponent } from './person-card.component';
import { PersonPhotos } from './person-photos.service';
import { type GroupPerson, PersonsGroupsComponent } from './persons-groups.component';

/**
 * Increment 213 (C-1.1–C-1.3): the persons section of a CPS case and a service case. It reads the
 * case's persons-section (each person's card facts and group, the referral date, the quick person
 * history) and shows the five sub-tabs with counts and one shared person card per person in a
 * responsive grid. The page projects its own per-person actions through an `ng-template` (confirm,
 * left the household, missing identifiers). It reloads when the case's people or their program
 * assignments change.
 */
@Component({
  selector: 'ccwis-case-persons',
  imports: [NgTemplateOutlet, PersonCardComponent, PersonsGroupsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (problem(); as p) {
      <p class="ds-error" role="alert">The person cards could not be loaded: {{ p }}</p>
    }
    <ccwis-persons-groups
      [people]="people()"
      [activeIds]="activeIds()"
      [cards]="section()?.cards"
      [quickLog]="section()?.quickPersonLog ?? []"
      [roleTable]="roleTable()"
      [label]="label()"
      [idPrefix]="idPrefix()"
      [hint]="hint()"
    >
      <ng-template let-gp>
        @if (cardOf(gp.personId); as card) {
          <ccwis-person-card
            [card]="card"
            [name]="gp.name"
            [roleTable]="roleTable()"
            [referralAt]="section()?.referralAt ?? null"
            [canEdit]="canEdit()"
            [photoUrl]="photos.url(card.photoDocumentId)()"
          >
            @if (actions(); as tpl) {
              <ng-container *ngTemplateOutlet="tpl; context: { $implicit: gp }" />
            }
          </ccwis-person-card>
        } @else {
          <span class="ds-muted">{{ gp.name }}</span>
          @if (actions(); as tpl) {
            <ng-container *ngTemplateOutlet="tpl; context: { $implicit: gp }" />
          }
        }
      </ng-template>
    </ccwis-persons-groups>
  `,
})
export class CasePersonsComponent {
  private readonly api = inject(CcwisApi);
  /** investigation (CPS case) or casework (service case). */
  readonly kind = input.required<'investigation' | 'casework'>();
  readonly caseId = input.required<string>();
  readonly people = input.required<readonly GroupPerson[]>();
  /** Open program assignments as the page knows them; a change reloads the cards and groups. */
  readonly activeIds = input<ReadonlySet<string>>(new Set());
  readonly roleTable = input('participant-role');
  readonly label = input('Persons');
  readonly idPrefix = input('case-persons');
  readonly hint = input('');
  /** The page's actions for a person, shown on the card. */
  protected readonly actions = contentChild<TemplateRef<{ $implicit: GroupPerson }>>(TemplateRef);

  private readonly session = inject(SessionService);
  /** Increment 214 (Q10): photos for viewers allowed to see them (the API sends the id only to them). */
  protected readonly photos = inject(PersonPhotos);
  protected readonly canEdit = () => this.session.can('person.person.use', 'use');
  protected readonly section = signal<PersonsSection | null>(null);
  protected readonly problem = signal('');
  private seq = 0;

  constructor() {
    effect(() => {
      const kind = this.kind();
      const id = this.caseId();
      this.people();
      this.activeIds();
      untracked(() => void this.load(kind, id));
    });
  }

  protected cardOf(personId: string): PersonCardFacts | undefined {
    return this.section()?.cards.find((c) => c.personId === personId);
  }

  private async load(kind: 'investigation' | 'casework', id: string): Promise<void> {
    const mine = ++this.seq;
    try {
      const s = await this.api.personsSection(kind, id);
      if (mine === this.seq) {
        this.section.set(s);
        this.problem.set('');
      }
    } catch (e) {
      if (mine === this.seq) this.problem.set(e instanceof Error ? e.message : 'try again later');
    }
  }
}
