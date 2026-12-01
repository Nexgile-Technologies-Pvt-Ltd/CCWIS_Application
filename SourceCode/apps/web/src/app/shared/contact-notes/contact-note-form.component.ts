import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  input,
  type OnInit,
  output,
  signal,
  viewChild,
} from '@angular/core';
import {
  AlertComponent,
  displayZoneOption,
  fromLocalInput,
  IconComponent,
  localInputValue,
} from '@ccwis/design/angular';
import { FormsModule, NgForm } from '@angular/forms';
import { AddressSearchComponent } from '../address-search.component';
import { CcwisApi } from '../../core/api/ccwis-api';
import { toProblem } from '../../core/api/api';
import { DocumentsPanelComponent } from '../documents-panel.component';
import { CodeLabels } from '../labels';
import {
  type ContactNote,
  type ContactNoteSettings,
  type ContactNotesContext,
  contactFieldLabel,
  hoursMinutes,
  localDay,
  minutesBetween,
  type RichNote,
} from './contact-note';
import { RichTextEditorComponent } from './rich-text-editor.component';

const pick = (m: Record<string, boolean>) => Object.keys(m).filter((k) => m[k]);
/** Increment 181: the time of day in the agency's zone (as the records show it). */
const hhmm = (iso: string) => localInputValue(iso).slice(11, 16);

export type NoteMode = 'new' | 'edit' | 'view';

/** Increment 181: a new note starts with purpose CPS ticked only on a CPS case (not a service case). */
function draftOf(n: ContactNote | null, purposes: string[] | null, source = 'cps') {
  const cps = source === 'cps' && (purposes === null || purposes.includes('cps'));
  const flags = (ids: readonly string[]) => Object.fromEntries(ids.map((id) => [id, true]));
  const now = new Date(Date.now()).toISOString();
  return {
    purposes: flags(n?.purposes ?? (cps ? ['cps'] : [])),
    type: n?.type ?? '',
    locationCode: n?.locationCode ?? '',
    location: n?.location ?? '',
    date: localDay(n?.occurredAt ?? now),
    start: hhmm(n?.occurredAt ?? now),
    end: n?.endedAt ? hhmm(n.endedAt) : '',
    travelH: n?.travelMinutes != null ? Math.floor(n.travelMinutes / 60) : null,
    travelM: n?.travelMinutes != null ? n.travelMinutes % 60 : null,
    people: flags(n?.participantPersonIds ?? []),
    others: (n?.otherPersons ?? []).map((o) => ({ name: o.name, role: o.role ?? '' })),
    direction: n?.direction ?? 'initiated',
    outcome: n ? (n.completed ? 'completed' : 'attempted') : '',
    subjects: flags(n?.subjectPersonIds ?? []),
    childSeenAlone: n?.childSeenAlone ?? false,
    inResidence: n?.inResidence ?? false,
    notes: n?.notes ?? null,
    text: n?.narrative ?? '',
  };
}

/**
 * Increment 150 (CJAMS Add Notes, v1 f0132–f0133, f0142; v3 f0096–f0097): the contact note on a CPS
 * case or a service case. Required fields come from `contacts.required-fields`. After the first SAVE
 * the note stays open (CJAMS: "click OK and click X to exit notes"), documents can be uploaded to it,
 * and changes are saved every `contacts.settings` autosave-seconds with the note's version
 * (If-Match), shown as "Contact notes last saved successfully at ...".
 */
@Component({
  selector: 'ccwis-contact-note-form',
  imports: [
    AddressSearchComponent,
    AlertComponent,
    IconComponent,
    FormsModule,
    DocumentsPanelComponent,
    RichTextEditorComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './contact-note-form.component.html',
  styleUrl: './contact-note-form.component.css',
})
export class ContactNoteFormComponent implements OnInit {
  private static next = 0;
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly ctx = input.required<ContactNotesContext>();
  readonly note = input<ContactNote | null>(null);
  readonly mode = input<NoteMode>('new');
  readonly settings = input.required<ContactNoteSettings>();
  /** Closed with BACK; `saved` says whether anything was saved while it was open. */
  readonly closed = output<{ saved: boolean }>();

  protected readonly id = `cn-${ContactNoteFormComponent.next++}`;
  protected d = draftOf(null, null);
  protected readonly noteId = signal<string | null>(null);
  protected readonly version = signal(0);
  protected readonly lastSaved = signal<string | null>(null);
  protected readonly notice = signal('');
  protected readonly problems = signal<string[]>([]);
  protected readonly autosaveProblem = signal('');
  protected readonly tried = signal(false);
  protected readonly busy = signal(false);
  protected readonly editing = signal<NoteMode>('new');
  protected readonly readonly = computed(() => this.editing() === 'view');
  protected readonly purposeOptions = computed(() => {
    const offered = this.ctx().purposes;
    const all = this.codes.options('contact-purpose');
    return offered ? all.filter((o) => offered.includes(o.key)) : all;
  });
  private dirty = false;
  private saved = false;
  /** Changes since the form opened; a save clears `dirty` only if none came in while it ran. */
  private changes = 0;
  private readonly form = viewChild(NgForm);

  constructor() {
    void this.codes.load(
      'contact-type',
      'contact-purpose',
      'contact-location',
      'contact-direction',
      'contact-source',
    );
    const timer = setInterval(() => void this.autosave(), 5_000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  ngOnInit(): void {
    const n = this.note();
    this.d = draftOf(n, this.ctx().purposes, this.ctx().source);
    this.noteId.set(n?.id ?? null);
    this.version.set(n?.version ?? 0);
    this.lastSaved.set(n?.updatedAt ?? null);
    this.editing.set(this.mode());
  }

  protected req(field: string): boolean {
    return this.settings().required.includes(field);
  }

  /** The fields left empty that the agency requires (shown once SAVE was tried). */
  protected missing(): Set<string> {
    const d = this.d;
    const empty: Record<string, boolean> = {
      purposes: pick(d.purposes).length === 0,
      type: !d.type,
      location: !d.locationCode,
      'end-time': !d.end,
      participants: pick(d.people).length === 0,
      direction: !d.direction,
      outcome: !d.outcome,
      subjects: pick(d.subjects).length === 0,
      notes: !(d.notes || d.text.trim()),
    };
    // CW-ASMT-007: the contact date and start time are always required (marked so on the form).
    const always = [!d.date && 'date', !d.start && 'start'].filter((f): f is string => !!f);
    return new Set([...always, ...this.settings().required.filter((f) => empty[f])]);
  }

  /** CW-ASMT-007: the missing fields by name, in form order, for the message shown on Save. */
  protected missingLabels(): string[] {
    const m = this.missing();
    const order = [
      'purposes',
      'type',
      'location',
      'date',
      'start',
      'end-time',
      'participants',
      'subjects',
      'direction',
      'outcome',
      'notes',
    ];
    return order.filter((f) => m.has(f)).map(contactFieldLabel);
  }

  protected bad(field: string): boolean {
    return this.tried() && this.missing().has(field);
  }

  protected duration(): string {
    const d = this.d;
    if (!d.date || !d.start || !d.end) return '';
    return hoursMinutes(minutesBetween(this.at(d.start), this.at(d.end)));
  }

  protected lastSavedText(): string {
    const at = this.lastSaved();
    const opts = { dateStyle: 'medium', timeStyle: 'medium', ...displayZoneOption() } as const;
    return at ? new Date(at).toLocaleString(undefined, opts) : '';
  }

  protected source(): string {
    return this.codes.label('contact-source', this.ctx().source);
  }

  protected touch(): void {
    this.dirty = true;
    this.changes++;
    this.autosaveProblem.set('');
  }

  protected edited(v: { note: RichNote | null; text: string }): void {
    this.d.notes = v.note;
    this.d.text = v.text;
    this.touch();
    // The editor is not an Angular control: mark the form changed for the leave-page guard.
    this.form()?.form.markAsDirty();
  }

  protected addOther(): void {
    this.d.others = [...this.d.others, { name: '', role: '' }];
  }

  protected removeOther(i: number): void {
    this.d.others = this.d.others.filter((_, n) => n !== i);
    this.touch();
  }

  protected async save(): Promise<void> {
    this.tried.set(true);
    if (this.missing().size) {
      // CW-ASMT-007: name what is missing, and move focus to the message so it is read out.
      this.problems.set([`Fill in the required fields: ${this.missingLabels().join(', ')}.`]);
      setTimeout(() => document.getElementById(`${this.id}-problems`)?.focus());
      return;
    }
    await this.send(false);
  }

  /** BACK right after SAVE: the save still running finishes first, so the list reloads with it. */
  protected async back(): Promise<void> {
    await this.inFlight;
    this.closed.emit({ saved: this.saved });
  }

  /** Saves a changed, already saved note on the interval (CJAMS autosave). */
  private async autosave(): Promise<void> {
    const due = this.lastAttempt + this.settings().autosaveSeconds * 1000 <= Date.now();
    if (!this.noteId() || !this.dirty || this.busy() || this.readonly() || !due || this.missing().size)
      return;
    await this.send(true);
  }
  private lastAttempt = 0;

  private at(time: string): string {
    return fromLocalInput(`${this.d.date}T${time}`);
  }

  private body() {
    const d = this.d;
    const travel =
      d.travelH === null && d.travelM === null ? undefined : (d.travelH ?? 0) * 60 + (d.travelM ?? 0);
    return {
      purposes: pick(d.purposes),
      type: d.type,
      ...(d.locationCode ? { locationCode: d.locationCode } : {}),
      ...(d.location.trim() ? { location: d.location.trim() } : {}),
      occurredAt: this.at(d.start),
      ...(d.end ? { endedAt: this.at(d.end) } : {}),
      ...(travel !== undefined ? { travelMinutes: travel } : {}),
      participantPersonIds: pick(d.people),
      otherPersons: d.others
        .filter((o) => o.name.trim())
        .map((o) => ({ name: o.name.trim(), ...(o.role.trim() ? { role: o.role.trim() } : {}) })),
      ...(d.direction ? { direction: d.direction } : {}),
      ...(d.outcome ? { completed: d.outcome === 'completed' } : {}),
      subjectPersonIds: pick(d.subjects),
      ...(this.ctx().childSeenAlone ? { childSeenAlone: d.childSeenAlone } : {}),
      ...(this.ctx().inResidence ? { inResidence: d.inResidence } : {}),
      narrative: d.text.trim(),
      ...(d.notes ? { notes: d.notes } : {}),
    };
  }

  private inFlight: Promise<void> = Promise.resolve();

  private send(auto: boolean): Promise<void> {
    const run = this.inFlight.then(() => this.sendNow(auto));
    this.inFlight = run;
    return run;
  }

  private async sendNow(auto: boolean): Promise<void> {
    this.busy.set(true);
    this.lastAttempt = Date.now();
    if (!auto) this.problems.set([]);
    const base = `${this.ctx().basePath}/contacts`;
    const before = this.changes;
    try {
      const id = this.noteId();
      if (id) {
        const r = await this.api.putPath<{ version: number; updatedAt: string }>(
          `${base}/${id}`,
          this.body(),
          this.version(),
        );
        this.version.set(r.version);
        this.lastSaved.set(r.updatedAt);
      } else {
        const r = await this.api.postPath<{ id?: string; contactId?: string; version?: number }>(
          base,
          this.body(),
        );
        this.noteId.set(r.contactId ?? r.id ?? null);
        this.version.set(r.version ?? 0);
        this.lastSaved.set(new Date(Date.now()).toISOString());
        this.editing.set('edit');
      }
      if (this.changes === before) {
        this.dirty = false;
        // Saved: leaving the page no longer asks (increment 110 guard).
        this.form()?.form.markAsPristine();
      }
      this.saved = true;
      if (!auto) this.notice.set('Contact details saved successfully!');
    } catch (err) {
      const p = toProblem(err);
      const lines = [p.message, ...p.details.map((x) => x.message)];
      if (auto) this.autosaveProblem.set(`Not saved automatically: ${lines.join(' ')}`);
      else this.problems.set(lines);
    } finally {
      this.busy.set(false);
    }
  }
}
