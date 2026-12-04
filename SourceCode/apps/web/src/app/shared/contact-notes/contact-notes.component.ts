import {
  ChangeDetectionStrategy,
  Component,
  computed,
  type ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { displayZoneOption, IconComponent, shortDate, shortDateTime } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { toProblem } from '../../core/api/api';
import { CodeLabels } from '../labels';
import {
  BLANK_QUERY,
  type ContactNote,
  type ContactNoteSettings,
  type ContactNotesContext,
  DEFAULT_SETTINGS,
  requiredFieldLabels,
  hoursMinutes,
  type ListMode,
  type ListQuery,
  minutesBetween,
  noteAsText,
  queryNotes,
  richText,
} from './contact-note';
import { ContactNoteFormComponent, type NoteMode } from './contact-note-form.component';
import { BodyDiagramsComponent } from '../body-diagram/body-diagrams.component';
import { RichNoteViewComponent } from './rich-note-view.component';

interface HistoryEntry {
  event: 'created' | 'changed' | 'pinned' | 'unpinned' | 'addendum';
  at: string;
  by: string;
  fields: string[];
}

/**
 * Increment 150 (CJAMS Contacts › Notes, v1 f0136 @40m04s, f0144 @43m08s; v3 f0751 @25m00s): the
 * notes list on a CPS case and a service case. Filter / Search / Sort with Reset, the Actions menu,
 * "Total notes count", and per note: contact date and time with duration; date of entry, who
 * entered it (unit, role) and last saved; purpose; contact ID, type, location and status; persons
 * contacted with their roles; subjects; the notes; history; pin, view, download and edit.
 */
@Component({
  selector: 'ccwis-contact-notes',
  imports: [
    IconComponent,
    FormsModule,
    ContactNoteFormComponent,
    RichNoteViewComponent,
    BodyDiagramsComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './contact-notes.component.html',
  styleUrl: './contact-notes.component.css',
})
export class ContactNotesComponent {
  private static next = 0;
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly ctx = input.required<ContactNotesContext>();
  readonly notes = input.required<readonly ContactNote[]>();
  readonly settings = input<ContactNoteSettings | null | undefined>(null);
  readonly canWork = input(false);
  /** Something was saved; the page reloads the notes. */
  readonly changed = output<string>();

  protected readonly id = `cnl-${ContactNotesComponent.next++}`;
  protected readonly mode = signal<ListMode>('none');
  protected readonly query = signal<ListQuery>({ ...BLANK_QUERY });
  protected readonly page = signal(1);
  protected readonly menuOpen = signal(false);
  protected readonly open = signal<{ mode: NoteMode; note: ContactNote | null } | null>(null);
  /** The note whose Notes dialog is open: by id, so a reloaded list (an edit just saved) shows. */
  private readonly shownId = signal<string | null>(null);
  protected readonly shown = computed(() => this.notes().find((n) => n.id === this.shownId()) ?? null);
  protected readonly history = signal<{ note: ContactNote; entries: HistoryEntry[] } | null>(null);
  protected readonly addendumFor = signal<ContactNote | null>(null);
  protected addendum = '';
  protected readonly problem = signal('');
  protected readonly busy = signal(false);
  protected readonly when = shortDateTime;
  protected readonly cfg = computed(() => this.settings() ?? DEFAULT_SETTINGS);
  /** CW-ASMT-007: what each note requires, shown on the list before Add notes is opened. */
  protected readonly requiredLabels = computed(() => requiredFieldLabels(this.cfg()));
  protected readonly filtered = computed(() => queryNotes(this.notes(), this.query(), (n) => this.words(n)));
  protected readonly pages = computed(() =>
    Math.max(1, Math.ceil(this.filtered().length / this.cfg().pageSize)),
  );
  protected readonly visible = computed(() => {
    const size = this.cfg().pageSize;
    const p = Math.min(this.page(), this.pages());
    return this.filtered().slice((p - 1) * size, p * size);
  });
  private readonly notesDialog = viewChild<ElementRef<HTMLDialogElement>>('notesDialog');
  private readonly historyDialog = viewChild<ElementRef<HTMLDialogElement>>('historyDialog');
  private readonly addendumDialog = viewChild<ElementRef<HTMLDialogElement>>('addendumDialog');

  constructor() {
    void this.codes.load(
      'contact-type',
      'contact-purpose',
      'contact-location',
      'contact-direction',
      'contact-source',
    );
  }

  protected setQuery(patch: Partial<ListQuery>): void {
    this.query.update((q) => ({ ...q, ...patch }));
    this.page.set(1);
  }

  protected reset(): void {
    this.mode.set('none');
    this.query.set({ ...BLANK_QUERY });
    this.page.set(1);
  }

  protected person(id: string): { name: string; roles: string } {
    return (
      this.ctx().people.find((p) => p.personId === id) ?? { name: 'Person no longer on the case', roles: '' }
    );
  }

  protected duration(n: ContactNote): string {
    return hoursMinutes(minutesBetween(n.occurredAt, n.endedAt));
  }

  protected travel(n: ContactNote): string {
    return hoursMinutes(n.travelMinutes);
  }

  protected time(iso: string | null): string {
    const opts = { hour: 'numeric', minute: '2-digit', ...displayZoneOption() } as const;
    return iso ? new Date(iso).toLocaleTimeString(undefined, opts) : '';
  }

  protected date(iso: string): string {
    return shortDate(iso);
  }

  protected labels(table: string, keys: readonly string[]): string {
    return keys.map((k) => this.codes.label(table, k)).join(', ');
  }

  protected startNew(): void {
    this.menuOpen.set(false);
    this.open.set({ mode: 'new', note: null });
  }

  protected openNote(note: ContactNote, mode: NoteMode): void {
    this.open.set({ mode, note });
  }

  protected closed(e: { saved: boolean }): void {
    this.open.set(null);
    if (e.saved) this.changed.emit('Contact details saved successfully!');
  }

  protected showNotes(n: ContactNote): void {
    this.shownId.set(n.id);
    this.notesDialog()?.nativeElement.showModal();
  }

  protected async showHistory(n: ContactNote): Promise<void> {
    this.problem.set('');
    try {
      const entries = await this.api.getPath<HistoryEntry[]>(
        `${this.ctx().basePath}/contacts/${n.id}/history`,
      );
      this.history.set({ note: n, entries });
      this.historyDialog()?.nativeElement.showModal();
    } catch (err) {
      this.problem.set(toProblem(err).message);
    }
  }

  protected startAddendum(n: ContactNote): void {
    this.addendum = '';
    this.addendumFor.set(n);
    this.addendumDialog()?.nativeElement.showModal();
  }

  protected close(which: 'notes' | 'history' | 'addendum'): void {
    const d = { notes: this.notesDialog, history: this.historyDialog, addendum: this.addendumDialog }[which];
    d()?.nativeElement.close();
  }

  protected saveAddendum(): Promise<void> {
    const n = this.addendumFor();
    if (!n) return Promise.resolve();
    return this.run(async () => {
      await this.api.postPath(`${this.ctx().basePath}/contacts/${n.id}/revise`, { narrative: this.addendum });
      this.close('addendum');
      return 'Addendum added.';
    });
  }

  protected pin(n: ContactNote): Promise<void> {
    return this.run(async () => {
      await this.api.postPath(`${this.ctx().basePath}/contacts/${n.id}/pin`, { pinned: !n.pinned });
      return n.pinned ? 'Note unpinned.' : 'Note pinned to the top.';
    });
  }

  protected download(n: ContactNote): void {
    const text = noteAsText(
      n,
      (t, k) => this.codes.label(t, k),
      (id) => this.person(id).name,
    );
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `contact-note-${n.contactId}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  protected noteText(n: ContactNote): string {
    return richText(n.notes, n.narrative);
  }

  private words(n: ContactNote): string {
    return [
      n.contactId,
      this.noteText(n),
      ...n.addenda.map((a) => a.narrative),
      this.codes.label('contact-type', n.type),
      this.codes.label('contact-location', n.locationCode ?? ''),
      n.location ?? '',
      this.labels('contact-purpose', n.purposes),
      n.author.name,
      ...[...n.participantPersonIds, ...n.subjectPersonIds].map((id) => this.person(id).name),
      ...n.otherPersons.map((o) => `${o.name} ${o.role ?? ''}`),
    ].join(' ');
  }

  private async run(work: () => Promise<string>): Promise<void> {
    this.busy.set(true);
    this.problem.set('');
    try {
      this.changed.emit(await work());
    } catch (err) {
      const p = toProblem(err);
      this.problem.set([p.message, ...p.details.map((x) => x.message)].join(' '));
    } finally {
      this.busy.set(false);
    }
  }
}
