import {
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CcwisApi } from '../core/api/ccwis-api';
import { toProblem } from '../core/api/api';
import { CodeLabels } from './labels';
import { DocumentIndexFieldsComponent } from './document-index-fields.component';
import {
  type IndexField,
  type IndexValues,
  type PersonOption,
  toApiValues,
  toFormValues,
} from './documents-types';

/** What the server accepts (documents.api ALLOWED_CONTENT_TYPES, MAX_UPLOAD_BYTES). */
export const DOCUMENT_TYPES: Readonly<Record<string, { label: string; extensions: readonly string[] }>> = {
  'application/pdf': { label: 'PDF', extensions: ['.pdf'] },
  'image/jpeg': { label: 'JPEG', extensions: ['.jpg', '.jpeg'] },
  'image/png': { label: 'PNG', extensions: ['.png'] },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': {
    label: 'Word (.docx)',
    extensions: ['.docx'],
  },
};
export const MAX_DOCUMENT_MB = 25;

type Stage = 'idle' | 'storing' | 'checking';

/** CPS-024: the browser could not store the file in the document store (not an API failure). */
class StorageProblem extends Error {}

/**
 * The one document upload (increment 141): a modal dialog shared by the intake report, the CPS case
 * and the service case's documents and signatures. It checks the file type and size before asking
 * the server, suggests a title from the file name, and says what is happening while the file is
 * stored and checked. The browser sends the file straight to the object store (signed URL); the
 * server checks the category and the record on every request.
 */
@Component({
  selector: 'ccwis-document-upload-dialog',
  imports: [FormsModule, DocumentIndexFieldsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dialog [attr.aria-labelledby]="id + '-h'" (cancel)="onCancel($event)">
      <form (ngSubmit)="save()" novalidate>
        <h2 [id]="id + '-h'">{{ documentId() ? 'Upload a new version' : 'Upload a document' }}</h2>
        @if (documentId()) {
          <p class="ds-muted">
            The new version becomes the current one; earlier versions are kept and can still be opened.
          </p>
        }
        <div class="ds-field">
          <label [for]="id + '-file'">File <span class="ds-req">(required)</span></label>
          <p class="ds-muted hint" [id]="id + '-hint'">{{ hint() }}</p>
          <input
            [id]="id + '-file'"
            name="file"
            type="file"
            [accept]="acceptAttr()"
            [attr.aria-describedby]="id + '-hint' + (fileError() ? ' ' + id + '-ferr' : '')"
            [attr.aria-invalid]="fileError() ? 'true' : null"
            (change)="pick($event)"
          />
          @if (file(); as f) {
            <p class="ds-muted chosen">{{ f.name }} · {{ size(f.size) }}</p>
          }
          @if (fileError(); as e) {
            <p class="ds-error" [id]="id + '-ferr'">{{ e }}</p>
          }
        </div>
        @if (documentId()) {
          <div class="ds-field">
            <label [for]="id + '-note'">What changed</label>
            <textarea
              [id]="id + '-note'"
              name="changeNote"
              maxlength="500"
              rows="2"
              [(ngModel)]="changeNote"
            ></textarea>
          </div>
        } @else {
          <div class="ds-field">
            <label [for]="id + '-title'">Title <span class="ds-req">(required)</span></label>
            <input [id]="id + '-title'" name="title" maxlength="200" [(ngModel)]="title" />
          </div>
          <div class="ds-field">
            <label [for]="id + '-cat'">Category</label>
            <select
              [id]="id + '-cat'"
              name="category"
              [(ngModel)]="categoryKey"
              (ngModelChange)="loadFields($event)"
            >
              @for (o of codes.options('document-category'); track o.key) {
                <option [value]="o.key">{{ o.label }}</option>
              }
            </select>
          </div>
          <!-- Increment 161: the category's index fields. -->
          <ccwis-document-index-fields
            [idPrefix]="id + '-ix'"
            [fields]="fields()"
            [people]="people()"
            [(values)]="indexValues"
          />
        }
        <p role="status" class="ds-muted">{{ stageText() }}</p>
        @if (problem(); as p) {
          <p class="ds-error" role="alert">{{ p }}</p>
        }
        <div class="actions">
          <button type="submit" class="ds-btn primary" [disabled]="!ready()">Upload</button>
          <button type="button" class="ds-btn" [disabled]="stage() !== 'idle'" (click)="close()">
            Cancel
          </button>
        </div>
      </form>
    </dialog>
  `,
  styles: `
    dialog {
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--bg);
      color: var(--text);
      padding: 1.25rem;
      width: min(34rem, calc(100vw - 2rem));
    }
    dialog::backdrop {
      background: var(--backdrop, rgb(0 0 0 / 0.45));
    }
    h2 {
      margin-top: 0;
      font-size: 1.25rem;
    }
    form {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }
    .hint,
    .chosen {
      margin: 0.15rem 0;
      font-size: 0.9rem;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
  `,
})
export class DocumentUploadDialogComponent {
  private static next = 0;
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  /** e.g. intake.report, investigation.case, casework.service-case. */
  readonly subjectType = input.required<string>();
  readonly subjectId = input.required<string>();
  readonly defaultCategory = input('case-records');
  /** Content types this place accepts (e-signature: PDF and images only); default every allowed type. */
  readonly types = input<readonly string[]>(Object.keys(DOCUMENT_TYPES));
  /** Increment 161: the record's people, for the "people the document is about" index field. */
  readonly people = input<readonly PersonOption[]>([]);
  /** Increment 161: set to upload a new version of this document instead of a new document. */
  readonly documentId = input<string | null>(null);
  /** Emits the new document's id once it is stored and checked. */
  readonly uploaded = output<string>();

  protected readonly id = `du-${DocumentUploadDialogComponent.next++}`;
  protected readonly file = signal<File | null>(null);
  protected readonly fileError = signal('');
  protected readonly problem = signal('');
  protected readonly stage = signal<Stage>('idle');
  protected title = '';
  protected categoryKey = 'case-records';
  protected changeNote = '';
  protected readonly fields = signal<IndexField[]>([]);
  protected readonly indexValues = signal<IndexValues>({});
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  constructor() {
    void this.codes.load('document-category');
  }

  open(): void {
    this.file.set(null);
    this.fileError.set('');
    this.problem.set('');
    this.stage.set('idle');
    this.title = '';
    this.changeNote = '';
    this.categoryKey = this.defaultCategory();
    this.indexValues.set({});
    if (!this.documentId()) void this.loadFields(this.categoryKey);
    this.dialog().nativeElement.showModal();
  }

  /** Increment 161: the category's index fields (none when they cannot be read). */
  protected async loadFields(category: string): Promise<void> {
    const fields = await this.api
      .documentsGet<IndexField[]>(`index-fields?category=${encodeURIComponent(category)}`)
      .catch(() => []);
    this.fields.set(fields);
    this.indexValues.set(toFormValues(fields, this.indexValues()));
  }

  protected close(): void {
    this.dialog().nativeElement.close();
  }

  /** Esc does not close the dialog while the file is being stored. */
  protected onCancel(e: Event): void {
    if (this.stage() !== 'idle') e.preventDefault();
  }

  protected readonly acceptAttr = () =>
    this.types()
      .flatMap((t) => [t, ...(DOCUMENT_TYPES[t]?.extensions ?? [])])
      .join(',');
  protected readonly hint = () => {
    const labels = this.types().map((t) => DOCUMENT_TYPES[t]?.label ?? t);
    const list = labels.length > 1 ? `${labels.slice(0, -1).join(', ')} or ${labels.at(-1)}` : labels[0];
    return `${list}, up to ${MAX_DOCUMENT_MB} MB.`;
  };
  protected readonly size = (bytes: number) =>
    bytes < 1024 * 1024
      ? `${Math.max(1, Math.round(bytes / 1024))} KB`
      : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  protected readonly stageText = () =>
    this.stage() === 'storing'
      ? 'Uploading the file…'
      : this.stage() === 'checking'
        ? 'Checking the file…'
        : '';
  protected readonly ready = () =>
    this.stage() === 'idle' &&
    !!this.file() &&
    !this.fileError() &&
    (!!this.documentId() || this.title.trim().length > 0);

  /** The file's content type, from the browser or, when it gives none, from the extension. */
  private typeOf(f: File): string {
    if (f.type) return f.type;
    const name = f.name.toLowerCase();
    return (
      Object.entries(DOCUMENT_TYPES).find(([, d]) => d.extensions.some((x) => name.endsWith(x)))?.[0] ?? ''
    );
  }

  protected pick(e: Event): void {
    const f = (e.target as HTMLInputElement).files?.[0] ?? null;
    this.file.set(f);
    this.problem.set('');
    if (!f) return this.fileError.set('');
    if (!this.types().includes(this.typeOf(f)))
      this.fileError.set(`That kind of file is not accepted. Use ${this.hint()}`);
    else if (f.size > MAX_DOCUMENT_MB * 1024 * 1024)
      this.fileError.set(`The file is larger than ${MAX_DOCUMENT_MB} MB.`);
    else if (f.size === 0) this.fileError.set('The file is empty.');
    else this.fileError.set('');
    if (!this.title.trim()) this.title = f.name.replace(/\.[^.]+$/, '').slice(0, 200);
  }

  protected async save(): Promise<void> {
    const f = this.file();
    if (!f || !this.ready()) return;
    this.problem.set('');
    this.stage.set('storing');
    let pending = '';
    try {
      const contentType = this.typeOf(f);
      const versionOf = this.documentId();
      const ticket = versionOf
        ? ((await this.api.documentsPost(`${versionOf}/versions`, {
            contentType,
            sizeBytes: f.size,
            changeNote: this.changeNote.trim() || undefined,
          })) as { versionNumber: number; uploadUrl: string })
        : ((await this.api.documentsPost('upload-requests', {
            categoryKey: this.categoryKey,
            subjectType: this.subjectType(),
            subjectId: this.subjectId(),
            title: this.title.trim(),
            contentType,
            sizeBytes: f.size,
            indexFields: toApiValues(this.fields(), this.indexValues()),
          })) as { document: { id: string }; uploadUrl: string });
      if (!versionOf) pending = (ticket as { document: { id: string } }).document.id;
      // CPS-024 (client defects 2026-11): the file goes straight from the browser to the document
      // store (a signed URL). A failure there used to read 'The service could not be reached' like a
      // lost connection; it now says the document store was the problem, so support knows where to look.
      let put: Response;
      try {
        put = await fetch(ticket.uploadUrl, {
          method: 'PUT',
          headers: { 'content-type': contentType },
          body: f,
        });
      } catch {
        throw new StorageProblem(
          'The file could not be sent to the document store. The store could not be reached from this ' +
            'browser or refused the request (storage address or CORS settings). Try again; if it keeps ' +
            'happening, contact support.',
        );
      }
      if (!put.ok)
        throw new StorageProblem(
          `The document store refused the file (status ${put.status}). Try again; if it keeps happening, ` +
            'contact support.',
        );
      this.stage.set('checking');
      const id = versionOf ?? (ticket as { document: { id: string } }).document.id;
      await this.api.documentsPost(
        'versionNumber' in ticket ? `${id}/versions/${ticket.versionNumber}/complete` : `${id}/complete`,
        {},
      );
      this.stage.set('idle');
      this.close();
      this.uploaded.emit(id);
    } catch (err) {
      this.stage.set('idle');
      this.problem.set(err instanceof StorageProblem ? err.message : toProblem(err).message);
      // CPS-039: a new document whose file never reached the store is given up, so it does not stay
      // in the list "Being checked" beside the next, successful upload.
      if (err instanceof StorageProblem && pending)
        void this.api.documentsPost(`${pending}/abandon`, {}).catch(() => undefined);
    }
  }
}
