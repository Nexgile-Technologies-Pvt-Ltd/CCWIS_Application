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
import { shortDate, shortDateTime } from '@ccwis/design/angular';
import { CcwisApi } from '../core/api/ccwis-api';
import { toProblem } from '../core/api/api';
import { DocumentIndexFieldsComponent } from './document-index-fields.component';
import { DocumentUploadDialogComponent } from './document-upload-dialog.component';
import {
  type DocumentRow,
  type DocumentVersionRow,
  type IndexField,
  type IndexValues,
  type PersonOption,
  toApiValues,
  toFormValues,
} from './documents-types';

/**
 * Increment 161 (model2.json `docs-document-detail`: Metadata, Versions, "New version", "Apply legal
 * hold", "Delete (audited)"): one document's index fields (saved with If-Match), its version history
 * with each version openable, a new version, a legal hold on the document, and the audited delete.
 * While a legal hold covers the document, nothing here changes it. The server checks every action.
 */
@Component({
  selector: 'ccwis-document-details-dialog',
  imports: [FormsModule, DocumentIndexFieldsComponent, DocumentUploadDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dialog [attr.aria-labelledby]="id + '-h'">
      @if (doc(); as d) {
        <div class="ds-stack">
          <h2 [id]="id + '-h'">{{ d.title }}</h2>
          <p class="ds-muted">Version {{ d.currentVersion ?? 1 }} · uploaded {{ when(d.createdAt) }}</p>
          @if (problem(); as p) {
            <p class="ds-error" role="alert">{{ p }}</p>
          }
          @if (notice(); as n) {
            <p role="status">{{ n }}</p>
          }
          @for (h of d.holds ?? []; track h.id) {
            <div class="hold" role="note">
              <strong>On legal hold</strong> since {{ date(h.placedAt)
              }}{{ h.scope === 'subject' ? ' (all documents of the record)' : '' }}.
              @if (h.reason) {
                <span> Reason: {{ h.reason }}</span>
              }
              It cannot be changed, replaced by a new version or deleted.
              @if (canHold() && h.scope === 'document') {
                <div class="ds-field">
                  <label [for]="id + '-rel'">Reason for releasing the hold</label>
                  <input [id]="id + '-rel'" name="release" maxlength="1000" [(ngModel)]="releaseReason" />
                </div>
                <button
                  type="button"
                  class="ds-btn small"
                  [disabled]="!releaseReason.trim()"
                  (click)="release(h.id, h.version)"
                >
                  Release the hold
                </button>
              }
            </div>
          }
          <form class="ds-stack" (ngSubmit)="saveIndex()" novalidate>
            <h3>Index</h3>
            <div class="ds-field">
              <label [for]="id + '-title'">Title</label>
              <input
                [id]="id + '-title'"
                name="title"
                maxlength="200"
                [disabled]="locked()"
                [(ngModel)]="title"
              />
            </div>
            <fieldset class="plain" [disabled]="locked()">
              <legend class="sr-only">Index fields</legend>
              <ccwis-document-index-fields
                [idPrefix]="id + '-ix'"
                [fields]="fields()"
                [people]="people()"
                [(values)]="values"
              />
            </fieldset>
            @if (!locked()) {
              <div>
                <button type="submit" class="ds-btn primary" [disabled]="!title.trim()">
                  Save the index
                </button>
              </div>
            }
          </form>
          <h3>Versions</h3>
          <table class="ds-table">
            <caption class="sr-only">
              Versions of
              {{
                d.title
              }}
            </caption>
            <thead>
              <tr>
                <th scope="col">Version</th>
                <th scope="col">Uploaded</th>
                <th scope="col">By</th>
                <th scope="col">What changed</th>
                <th scope="col"><span class="sr-only">Open</span></th>
              </tr>
            </thead>
            <tbody>
              @for (v of versions(); track v.number) {
                <tr>
                  <td>{{ v.number }}{{ v.current ? ' (current)' : '' }}</td>
                  <td>{{ when(v.uploadedAt) }}</td>
                  <td>{{ v.uploadedBy }}</td>
                  <td>{{ v.changeNote ?? '' }}</td>
                  <td>
                    @if (v.scanStatus === 'clean') {
                      <button type="button" class="ds-btn small" (click)="openVersion(v.number)">
                        Open<span class="sr-only"> version {{ v.number }}</span>
                      </button>
                    } @else {
                      <span class="ds-muted">{{ v.completed ? 'being checked' : 'not uploaded' }}</span>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
          <div class="actions">
            @if (canEdit() && !held()) {
              <button type="button" class="ds-btn" (click)="versionDialog.open()">
                Upload a new version
              </button>
            }
          </div>
          @if (canHold() && !ownHold()) {
            <div class="ds-field">
              <label [for]="id + '-hold'">Reason for a legal hold</label>
              <input [id]="id + '-hold'" name="hold" maxlength="1000" [(ngModel)]="holdReason" />
            </div>
            <div>
              <button type="button" class="ds-btn" [disabled]="!holdReason.trim()" (click)="placeHold()">
                Place a legal hold
              </button>
            </div>
          }
          @if (canDelete() && !held()) {
            <div class="ds-field">
              <label [for]="id + '-del'">Reason for deleting</label>
              <input [id]="id + '-del'" name="delete" maxlength="1000" [(ngModel)]="deleteReason" />
            </div>
            <div>
              <button
                type="button"
                class="ds-btn danger"
                [disabled]="!deleteReason.trim()"
                (click)="remove()"
              >
                Delete the document
              </button>
            </div>
          }
          <div class="actions"><button type="button" class="ds-btn" (click)="close()">Close</button></div>
        </div>
        <ccwis-document-upload-dialog
          #versionDialog
          [subjectType]="''"
          [subjectId]="''"
          [documentId]="d.id"
          (uploaded)="versionAdded()"
        />
      }
    </dialog>
  `,
  styles: `
    dialog {
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--bg);
      color: var(--text);
      padding: 1.25rem;
      width: min(48rem, calc(100vw - 2rem));
    }
    dialog::backdrop {
      background: var(--backdrop, rgb(0 0 0 / 0.45));
    }
    h2 {
      margin-top: 0;
      font-size: 1.25rem;
    }
    h3 {
      font-size: 1.05rem;
      margin: 0.5rem 0 0;
    }
    .hold {
      border-left: 4px solid var(--warning);
      padding: 0.5rem 0.75rem;
      background: var(--bg-alt);
    }
    .plain {
      border: 0;
      padding: 0;
      margin: 0;
      min-width: 0;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
  `,
})
export class DocumentDetailsDialogComponent {
  private static next = 0;
  private readonly api = inject(CcwisApi);
  readonly people = input<readonly PersonOption[]>([]);
  readonly canEdit = input(false);
  readonly canHold = input(false);
  readonly canDelete = input(false);
  /** Something about the document changed (index, version, hold, deleted): reload the list. */
  readonly changed = output<void>();

  protected readonly id = `dd-${DocumentDetailsDialogComponent.next++}`;
  protected readonly doc = signal<DocumentRow | null>(null);
  protected readonly versions = signal<DocumentVersionRow[]>([]);
  protected readonly fields = signal<IndexField[]>([]);
  protected readonly values = signal<IndexValues>({});
  protected readonly problem = signal('');
  protected readonly notice = signal('');
  protected readonly when = shortDateTime;
  protected readonly date = shortDate;
  protected title = '';
  protected holdReason = '';
  protected releaseReason = '';
  protected deleteReason = '';
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  protected readonly held = () => (this.doc()?.holds ?? []).length > 0;
  protected readonly ownHold = () => (this.doc()?.holds ?? []).some((h) => h.scope === 'document');
  protected readonly locked = () => !this.canEdit() || this.held();

  async open(d: DocumentRow): Promise<void> {
    this.problem.set('');
    this.notice.set('');
    this.holdReason = this.releaseReason = this.deleteReason = '';
    this.show(d);
    this.dialog().nativeElement.showModal();
    await this.loadDetails(d);
  }

  /** The document shown, while the dialog is open. */
  shownId(): string | undefined {
    return this.dialog().nativeElement.open ? this.doc()?.id : undefined;
  }

  /** The panel reloaded its list: show the fresh row. */
  refresh(d: DocumentRow | undefined): void {
    if (!d) return this.close();
    this.show(d);
    void this.loadDetails(d);
  }

  protected close(): void {
    this.dialog().nativeElement.close();
  }

  protected async saveIndex(): Promise<void> {
    const d = this.doc();
    if (!d) return;
    await this.act('Index saved.', () =>
      this.api.documentsPut(
        `${d.id}/index`,
        { title: this.title.trim(), indexFields: toApiValues(this.fields(), this.values()) },
        d.version,
      ),
    );
  }

  protected async placeHold(): Promise<void> {
    const d = this.doc();
    if (!d) return;
    await this.act('Legal hold placed.', () =>
      this.api.documentsPost('legal-holds', { documentId: d.id, reason: this.holdReason.trim() }),
    );
  }

  protected async release(holdId: string, version: number): Promise<void> {
    await this.act('Legal hold released.', () =>
      this.api.documentsPost(`legal-holds/${holdId}/release`, { reason: this.releaseReason.trim() }, version),
    );
  }

  protected async remove(): Promise<void> {
    const d = this.doc();
    if (!d) return;
    await this.act('Document deleted.', () =>
      this.api.documentsDelete(d.id, this.deleteReason.trim(), d.version),
    );
  }

  protected versionAdded(): void {
    this.notice.set('New version uploaded and checked.');
    this.changed.emit();
  }

  protected async openVersion(n: number): Promise<void> {
    const d = this.doc();
    if (!d) return;
    try {
      const r = await this.api.documentsGet<{ url: string }>(`${d.id}/versions/${n}/download`);
      window.open(r.url, '_blank', 'noopener');
    } catch (err) {
      this.problem.set(toProblem(err).message);
    }
  }

  private show(d: DocumentRow): void {
    this.doc.set(d);
    this.title = d.title;
  }

  private async loadDetails(d: DocumentRow): Promise<void> {
    try {
      const [fields, versions] = await Promise.all([
        this.api.documentsGet<IndexField[]>(`index-fields?category=${encodeURIComponent(d.categoryKey)}`),
        this.api.documentsGet<DocumentVersionRow[]>(`${d.id}/versions`),
      ]);
      this.fields.set(fields);
      this.values.set(toFormValues(fields, d.indexFields));
      this.versions.set(versions);
    } catch (err) {
      this.problem.set(toProblem(err).message);
    }
  }

  private async act(done: string, call: () => Promise<unknown>): Promise<void> {
    this.problem.set('');
    this.notice.set('');
    try {
      await call();
      this.notice.set(done);
      this.holdReason = this.releaseReason = this.deleteReason = '';
      this.changed.emit();
    } catch (err) {
      this.problem.set(toProblem(err).message);
    }
  }
}
