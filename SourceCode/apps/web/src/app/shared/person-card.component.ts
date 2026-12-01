import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  type OnInit,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { AvatarComponent, IconComponent, shortDate } from '@ccwis/design/angular';
import type { PersonCardFacts } from '../core/api/ccwis-api';
import { ageYears, CodeLabels } from './labels';
import { ageOn } from './person-card-age';
import { personIdOf } from './person-id';
import { type PersonHistoryKind, PersonHistoryDialogComponent } from './person-history-dialog.component';

/** The role that marks the initial contact caregiver (participant-role; increment 88). */
const INITIAL_CONTACT_CAREGIVER = 'initial-contact-caregiver';
const PHONE_TYPES: Record<string, string> = { mobile: 'Cell', 'home-phone': 'Home', 'work-phone': 'Work' };

/**
 * Increment 213 (C-1.3): the one person card both case pages use (the CPS case Household tab and
 * the service case Overview). Name with a head-of-household tag; a phone button whose tooltip lists
 * the phones; the photo slot (`photoUrl`, increment 214: the documents module's restricted
 * category `person-photo`; initials without one); the program area, which opens every program assignment the
 * person has had; person ID (the one identifier on screen, owner decision Q8), date of birth, age, age at referral, gender, address and
 * roles; and footer icon buttons (removal history, placement history, profile, edit) plus the
 * initial-contact-caregiver mark. Every icon button has an accessible name and a tooltip that shows
 * on hover and on focus and closes with Escape (WCAG 1.4.13). The page projects its own actions
 * (confirm, left the household, missing identifiers).
 */
@Component({
  selector: 'ccwis-person-card',
  imports: [RouterLink, AvatarComponent, IconComponent, PersonHistoryDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './person-card.component.html',
  styleUrl: './person-card.component.css',
})
export class PersonCardComponent implements OnInit {
  private static next = 0;
  protected readonly codes = inject(CodeLabels);
  readonly card = input.required<PersonCardFacts>();
  readonly name = input.required<string>();
  /** The role code table of the page (participant-role on a CPS case, case-member-role on a service case). */
  readonly roleTable = input('participant-role');
  /** When the intake was received, for the age at referral. */
  readonly referralAt = input<string | null>(null);
  /** The viewer may change the person record (person.person.use). */
  readonly canEdit = input(false);
  /** Increment 214: the person's photo (documents module, category `person-photo`); initials until then. */
  readonly photoUrl = input<string | null>(null);

  protected readonly id = `pc-${PersonCardComponent.next++}`;
  protected readonly tip = signal<string | null>(null);
  protected readonly date = shortDate;
  /** Increment 214 (Q8): the sequence Person ID. */
  protected readonly personId = computed(() => personIdOf(this.card()));
  protected readonly age = computed(() => ageYears(this.card().birthDate));
  protected readonly ageAtReferral = computed(() => ageOn(this.card().birthDate, this.referralAt()));
  protected readonly initialContactCaregiver = computed(() =>
    this.card().roles.includes(INITIAL_CONTACT_CAREGIVER),
  );
  protected readonly program = computed(() => {
    const open = this.card().programs;
    if (!open.length) return 'No active program';
    return open
      .map((p) =>
        [
          this.codes.label('program-area', p.programArea),
          this.codes.label('sub-program-area', p.subProgramArea),
        ]
          .filter(Boolean)
          .join(' · '),
      )
      .join('; ');
  });

  /** The footer icon buttons: the pop-ups, then the profile and (with the permission) edit links. */
  protected readonly footer = computed(() => [
    { key: 'removals', label: 'Removal history', icon: 'directions_walk', link: false },
    { key: 'placements', label: 'Placement history', icon: 'home', link: false },
    { key: 'profile', label: 'Profile', icon: 'account_box', link: true },
    ...(this.canEdit() ? [{ key: 'edit', label: 'Edit person', icon: 'edit', link: true }] : []),
  ]);

  ngOnInit(): void {
    void this.codes.load('program-area', 'sub-program-area', 'sex', this.roleTable()).catch(() => undefined);
  }

  protected phoneType(type: string | null): string {
    return type ? (PHONE_TYPES[type] ?? this.codes.label('contact-method-type', type)) : 'Phone';
  }

  protected roleText(): string {
    return this.card()
      .roles.map((r) => this.codes.label(this.roleTable(), r))
      .join(', ');
  }

  protected ageText(n: number | null): string {
    if (n === null) return '—';
    return n < 1 ? 'Under 1' : `${n}`;
  }

  protected show(key: string): void {
    this.tip.set(key);
  }

  protected hide(key?: string): void {
    if (!key || this.tip() === key) this.tip.set(null);
  }

  protected open(dialog: PersonHistoryDialogComponent, kind: PersonHistoryKind, event: Event): void {
    this.tip.set(null);
    void dialog.open(kind, event.currentTarget as HTMLElement);
  }
}
