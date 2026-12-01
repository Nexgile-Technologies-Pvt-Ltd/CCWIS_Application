import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { PersonSummary } from '../core/api/ccwis-api';
import { CodeLabels, personName } from './labels';
import { PersonFinderComponent } from './person-finder.component';

import { IconComponent } from '@ccwis/design/angular';
/**
 * Add a person to a case (increment 99; CJAMS case "Persons" tab): search the person index, or
 * create the person, then choose their roles from the case's role table. The page sends it.
 */
@Component({
  selector: 'ccwis-add-person',
  imports: [IconComponent, FormsModule, PersonFinderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!open()) {
      <button type="button" class="ds-btn" (click)="open.set(true)">{{ label() }}</button>
    } @else {
      <section class="block" [attr.aria-labelledby]="uid + '-h'">
        <h3 class="h3" [id]="uid + '-h'">{{ heading() }}</h3>
        @if (chosen(); as p) {
          <p>
            <strong>{{ name(p) }}</strong>
          </p>
          <fieldset class="ds-field plain">
            <legend class="ds-label">Person role <span class="ds-req">(required)</span></legend>
            @for (o of codes.options('person-role'); track o.key) {
              <label class="ds-check"
                ><input type="radio" [name]="uid + '-person-role'" [value]="o.key" [(ngModel)]="personRole" />
                {{ o.label }}</label
              >
            }
          </fieldset>
          <fieldset class="ds-field plain">
            <legend class="ds-label">Roles <span class="ds-req">(required)</span></legend>
            @for (o of codes.options(roleTable()); track o.key) {
              <label class="ds-check"
                ><input type="checkbox" [name]="uid + '-r-' + o.key" [(ngModel)]="roles[o.key]" />
                {{ o.label }}</label
              >
            }
          </fieldset>
          <div class="row">
            <button
              type="button"
              class="ds-btn primary"
              [disabled]="busy() || !picked().length || !personRole"
              (click)="add(p)"
            >
              <ds-icon name="add" [size]="18" /> Add to the case
            </button>
            <button type="button" class="ds-btn" (click)="chosen.set(null)">Choose someone else</button>
          </div>
        } @else {
          <ccwis-person-finder [prefill]="prefill()" (chosen)="pick($event)" />
        }
        <button type="button" class="ds-btn small" (click)="close()">Cancel</button>
      </section>
    }
  `,
  styles: `
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem 1rem;
      align-items: center;
    }
  `,
})
export class AddPersonComponent {
  private static next = 0;
  protected readonly uid = `ap-${AddPersonComponent.next++}`;
  protected readonly codes = inject(CodeLabels);
  /** Increment 190 (ROH-27): completing a quick person card reuses the form with its own words. */
  readonly label = input('Add a person');
  readonly heading = input('Add a person to the case');
  readonly prefill = input<{ givenName: string; familyName: string; birthDate: string | null } | null>(null);
  /** The case's role code table: participant-role (CPS case) or case-member-role (service case). */
  readonly roleTable = input.required<string>();
  readonly busy = input(false);
  /** Increment 143: CJAMS Person Role* (in-household or other) goes with the roles. */
  readonly added = output<{ personId: string; roles: string[]; personRole: string }>();

  protected readonly open = signal(false);
  protected readonly chosen = signal<PersonSummary | null>(null);
  protected readonly name = personName;
  protected roles: Record<string, boolean> = {};
  protected personRole = '';

  protected picked(): string[] {
    return Object.keys(this.roles).filter((k) => this.roles[k]);
  }

  protected pick(p: PersonSummary): void {
    void this.codes.load(this.roleTable(), 'person-role');
    this.roles = {};
    this.personRole = '';
    this.chosen.set(p);
  }

  protected add(p: PersonSummary): void {
    this.added.emit({ personId: p.id, roles: this.picked(), personRole: this.personRole });
    this.close();
  }

  protected close(): void {
    this.open.set(false);
    this.chosen.set(null);
    this.roles = {};
    this.personRole = '';
  }
}
