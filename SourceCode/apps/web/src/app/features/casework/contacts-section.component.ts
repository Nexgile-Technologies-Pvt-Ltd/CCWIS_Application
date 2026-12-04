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
import { AlertComponent, shortDateTime, StatusChipComponent } from '@ccwis/design/angular';
import { CcwisApi, type CaseContactsView, type ServiceCaseView } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import type { ContactNotesContext } from '../../shared/contact-notes/contact-note';
import { ContactNotesComponent } from '../../shared/contact-notes/contact-notes.component';
import { CodeLabels, personName } from '../../shared/labels';

/**
 * Contacts on the service case and the monthly caseworker visit for each child in care
 * (increment 18). Increment 150: the CJAMS Notes list and Add Notes form shared with the CPS case
 * (`ccwis-contact-notes`), with Source "Service case" and the product's monthly-visit measures
 * (child seen alone, visit where the child lives). An attempted contact is not a monthly visit.
 */
@Component({
  selector: 'ccwis-contacts-section',
  imports: [AlertComponent, StatusChipComponent, ContactNotesComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './contacts-section.component.html',
  styleUrls: ['./removals-section.component.css', './contacts-section.component.css'],
})
export class ContactsSectionComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly case = input.required<ServiceCaseView>();
  readonly changed = output<string>();

  protected readonly data = signal<CaseContactsView>({ contacts: [], visits: [] });
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly dateTime = shortDateTime;

  protected readonly canWork = computed(() => this.case().isFamilyWorker && this.case().status === 'open');
  protected readonly ctx = computed<ContactNotesContext>(() => {
    const c = this.case();
    return {
      basePath: `casework/cases/${c.id}`,
      caseRef: { kind: 'service', id: c.id },
      documentSubject: 'casework.contact',
      source: 'service-case',
      people: c.members.map((m) => ({
        personId: m.personId,
        name: personName(m.person),
        roles: m.roles.map((r) => this.codes.label('case-member-role', r)).join(', '),
      })),
      purposes: null,
      childSeenAlone: true,
      inResidence: true,
    };
  });

  async ngOnInit(): Promise<void> {
    await Promise.all([this.load(), this.codes.load('case-member-role')]);
  }

  protected async load(): Promise<void> {
    try {
      this.data.set(await this.api.caseContacts(this.case().id));
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected async saved(message: string): Promise<void> {
    await this.load();
    this.changed.emit(message);
  }

  protected name(personId: string): string {
    return personName(this.case().members.find((m) => m.personId === personId)?.person);
  }

  protected monthLabel(month: string): string {
    const [y, m] = month.split('-').map(Number);
    return new Date(Date.UTC(y ?? 2000, (m ?? 1) - 1, 15)).toLocaleDateString('en-US', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
  }
}
