import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { type CaseView } from '../../core/api/ccwis-api';
import type { ContactNotesContext } from '../../shared/contact-notes/contact-note';
import { ContactNotesComponent } from '../../shared/contact-notes/contact-notes.component';
import { CodeLabels, personName } from '../../shared/labels';

/** Minutes between two instants, as "1 h 15 min". */
export function duration(from: string, to: string | null | undefined): string {
  if (!to) return '';
  const m = Math.round((Date.parse(to) - Date.parse(from)) / 60_000);
  if (m < 0) return '';
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
}

/**
 * Contacts on a CPS case (increment 89; CJAMS contact notes). Increment 150: the CJAMS Notes list and
 * Add Notes form shared with the service case (`ccwis-contact-notes`), with the case's people and
 * their roles, the purposes a CPS case offers, and Source "CPS". A completed face-to-face contact
 * with everyone who must be seen meets the response (server rule, unchanged).
 */
@Component({
  selector: 'ccwis-case-contacts',
  imports: [ContactNotesComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ccwis-contact-notes
      [ctx]="ctx()"
      [notes]="case().contactNotes ?? []"
      [settings]="case().contactSettings"
      [canWork]="canWork()"
      (changed)="changed.emit($event)"
    />
  `,
})
export class CaseContactsComponent {
  private readonly codes = inject(CodeLabels);
  readonly case = input.required<CaseView>();
  readonly canWork = input(false);
  readonly changed = output<string>();

  constructor() {
    void this.codes.load('participant-role');
  }

  protected readonly ctx = computed<ContactNotesContext>(() => {
    const c = this.case();
    return {
      basePath: `investigation/cases/${c.id}`,
      caseRef: { kind: 'cps', id: c.id },
      documentSubject: 'investigation.contact',
      source: 'cps',
      people: c.participants.map((p) => ({
        personId: p.personId,
        name: personName(p.person),
        roles: p.roles.map((r) => this.codes.label('participant-role', r)).join(', '),
      })),
      purposes: c.contactPurposes ?? null,
      childSeenAlone: true,
      inResidence: false,
    };
  });
}
