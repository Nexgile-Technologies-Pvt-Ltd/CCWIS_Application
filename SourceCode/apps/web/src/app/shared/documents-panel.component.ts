import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IconComponent, shortDate, shortDateTime } from '@ccwis/design/angular';
import { CcwisApi } from '../core/api/ccwis-api';
import { toProblem } from '../core/api/api';
import { SessionService } from '../core/session/session.service';
import { DocumentDetailsDialogComponent } from './document-details-dialog.component';
import { DocumentUploadDialogComponent } from './document-upload-dialog.component';
import type { DocumentRow, LegalHold, PersonOption } from './documents-types';
import { CodeLabels } from './labels';

/**
 * Documents on a record (increment 102; CJAMS intake "Document" tab and CPS case "Documents" tab):
 * the files filed against the record, by category, and an upload that is checked before it can be
 * opened. Category access is checked by the server on every list, upload and download.
 * Increment 161: each document's index fields (type, date, received from, keywords) and version,
 * a filter over them, the legal holds that cover it, a details dialog (index, versions, hold,
 * delete), and a legal hold on all of the record's documents.
 * Unified pass (U-DOCUMENTS): each document is a row (file tile, title, metadata line, version,
 * check status and hold chips, Open and Details), the upload sits in its own area, and the empty,
 * success and error messages share the unified look. Actions, metadata and rules are unchanged.
 */
@Component({
  selector: 'ccwis-documents-panel',
  imports: [FormsModule, IconComponent, DocumentUploadDialogComponent, DocumentDetailsDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="ds-card" [attr.aria-labelledby]="hid">
      <header>
        <h2 [id]="hid">{{ heading() }}</h2>
      </header>
      <div class="ds-card-body ds-stack">
        @if (problem(); as e) {
          <p class="ds-error msg error" role="alert">
            <ds-icon name="error" [size]="18" /><span>{{ e }}</span>
          </p>
        }
        @if (notice(); as n) {
          <p class="msg ok" role="status">
            <ds-icon name="check_circle" [size]="18" /><span>{{ n }}</span>
          </p>
        }
        @for (h of recordHolds(); track h.id) {
          <div class="hold" role="note">
            <strong>Legal hold on all documents of this record</strong> since {{ date(h.placedAt) }}.
            @if (h.reason) {
              <span> Reason: {{ h.reason }}</span>
            }
            @if (canHold()) {
              <div class="inline">
                <label [for]="hid + '-rel'">Reason for releasing</label>
                <input [id]="hid + '-rel'" name="release" maxlength="1000" [(ngModel)]="releaseReason" />
                <button
                  type="button"
                  class="ds-btn small"
                  [disabled]="!releaseReason.trim()"
                  (click)="releaseRecordHold(h)"
                >
                  Release the hold
                </button>
              </div>
            }
          </div>
        }
        @if (documents().length > 1) {
          <div class="filters" role="search" [attr.aria-label]="'Filter ' + heading()">
            <div class="ds-field">
              <label [for]="hid + '-q'">Filter by title, keyword or source</label>
              <input [id]="hid + '-q'" name="q" [ngModel]="query()" (ngModelChange)="query.set($event)" />
            </div>
            <div class="ds-field">
              <label [for]="hid + '-t'">Document type</label>
              <select [id]="hid + '-t'" name="t" [ngModel]="type()" (ngModelChange)="type.set($event)">
                <option value="">All types</option>
                @for (o of typeOptions(); track o.key) {
                  <option [value]="o.key">{{ o.label }}</option>
                }
              </select>
            </div>
          </div>
        }
        <ul class="items">
          @for (d of shown(); track d.id) {
            @let st = status(d);
            <li class="doc">
              <span class="file" aria-hidden="true">
                <ds-icon [name]="isImage(d) ? 'image' : 'file_present'" [size]="20" />
                @if (ext(d); as x) {
                  <span class="ext">{{ x }}</span>
                }
              </span>
              <div class="main">
                <strong class="title">{{ d.title }}</strong>
                <span class="meta"
                  >{{ codes.label('document-category', d.categoryKey) }}{{ typeLabel(d) }} · {{ docDate(d) }}
                  @if (datedOn(d)) {
                    <span class="sep"> · uploaded {{ when(d.createdAt) }}</span>
                  }
                </span>
                @if (about(d); as a) {
                  <span class="meta">from {{ a }}</span>
                }
              </div>
              <div class="tags">
                <span class="chip">Version {{ d.currentVersion ?? 1 }}</span>
                <span [class]="'chip status ' + st.tone"
                  ><ds-icon [name]="st.icon" [size]="14" />{{ st.label }}</span
                >
                @if (d.holds?.length) {
                  <span class="chip badge"><ds-icon name="lock" [size]="14" />On legal hold</span>
                }
              </div>
              <div class="acts">
                @if (d.scanStatus === 'clean') {
                  <button type="button" class="ds-btn small" (click)="open(d)">
                    Open<span class="sr-only"> {{ d.title }}</span>
                  </button>
                }
                <button type="button" class="ds-btn small" (click)="details.open(d)">
                  Details<span class="sr-only"> of {{ d.title }}</span>
                </button>
              </div>
            </li>
          } @empty {
            <li class="empty">
              <ds-icon name="folder" [size]="20" />
              <span>{{ documents().length ? 'No documents match the filter.' : 'No documents.' }}</span>
            </li>
          }
        </ul>
        @if (canUpload()) {
          <div class="upload">
            <span class="up-icon" aria-hidden="true"><ds-icon name="upload_file" [size]="22" /></span>
            <p class="up-text">Each file is checked before it can be opened.</p>
            <button type="button" class="ds-btn primary" (click)="dialog.open()">
              <ds-icon name="file_upload" [size]="18" />Upload a document
            </button>
          </div>
        }
        <div class="actions">
          @if (canHold() && !recordHolds().length) {
            <div class="inline">
              <label [for]="hid + '-hold'">Reason for a legal hold on all documents</label>
              <input [id]="hid + '-hold'" name="hold" maxlength="1000" [(ngModel)]="holdReason" />
              <button
                type="button"
                class="ds-btn small"
                [disabled]="!holdReason.trim()"
                (click)="holdRecord()"
              >
                Place a legal hold on all documents
              </button>
            </div>
          }
        </div>
        <ccwis-document-upload-dialog
          #dialog
          [subjectType]="subjectType()"
          [subjectId]="subjectId()"
          [defaultCategory]="defaultCategory()"
          [people]="people()"
          (uploaded)="uploaded()"
        />
        <ccwis-document-details-dialog
          #details
          [people]="people()"
          [canEdit]="canUpload()"
          [canHold]="canHold()"
          [canDelete]="session.can('documents.document.delete', 'use')"
          (changed)="changed()"
        />
      </div>
    </section>
  `,
  styleUrl: './documents-panel.component.css',
})
export class DocumentsPanelComponent {
  private readonly api = inject(CcwisApi);
  protected readonly session = inject(SessionService);
  protected readonly codes = inject(CodeLabels);
  /** e.g. intake.report, investigation.case, casework.service-case. */
  readonly subjectType = input.required<string>();
  readonly subjectId = input.required<string>();
  readonly canUpload = input(false);
  /** Increment 150: a panel inside a contact note names itself so. */
  readonly heading = input('Documents');
  /** Increment 155: the category the upload starts with (education report cards). */
  readonly defaultCategory = input('case-records');
  /** Increment 161: the record's people, for "people the document is about". */
  readonly people = input<readonly PersonOption[]>([]);
  private static next = 0;
  protected readonly hid = `dp-h-${DocumentsPanelComponent.next++}`;
  private readonly details = viewChild<DocumentDetailsDialogComponent>('details');

  protected readonly documents = signal<DocumentRow[]>([]);
  protected readonly recordHolds = signal<LegalHold[]>([]);
  protected readonly problem = signal('');
  protected readonly notice = signal('');
  protected readonly query = signal('');
  protected readonly type = signal('');
  protected readonly when = shortDateTime;
  protected readonly date = shortDate;
  protected holdReason = '';
  protected releaseReason = '';
  protected readonly canHold = () => this.session.can('documents.legal-hold.use', 'use');

  /** The document types in use, labelled from each category's type table. */
  protected readonly typeOptions = computed(() => {
    const seen = new Map<string, string>();
    for (const d of this.documents()) {
      const t = this.typeOf(d);
      if (t) seen.set(t, this.codes.label(`document-type-${d.categoryKey}`, t));
    }
    return [...seen].map(([key, label]) => ({ key, label }));
  });

  protected readonly shown = computed(() => {
    const q = this.query().trim().toLowerCase();
    const t = this.type();
    return this.documents().filter((d) => {
      if (t && this.typeOf(d) !== t) return false;
      if (!q) return true;
      const ix = d.indexFields ?? {};
      const words = Array.isArray(ix['keywords']) ? (ix['keywords'] as string[]) : [];
      return [d.title, String(ix['received-from'] ?? ''), ...words].some((s) => s.toLowerCase().includes(q));
    });
  });

  constructor() {
    void this.codes.load('document-category');
    effect(() => {
      const type = this.subjectType();
      const id = this.subjectId();
      void this.load(type, id);
    });
  }

  protected typeOf(d: DocumentRow): string {
    const t = d.indexFields?.['document-type'];
    return typeof t === 'string' ? t : '';
  }
  protected typeLabel(d: DocumentRow): string {
    const t = this.typeOf(d);
    return t ? ` · ${this.codes.label(`document-type-${d.categoryKey}`, t)}` : '';
  }
  protected docDate(d: DocumentRow): string {
    const v = d.indexFields?.['document-date'];
    return typeof v === 'string' ? `dated ${shortDate(v)}` : this.when(d.createdAt);
  }
  /** The document has its own date (index field), so the upload time is shown beside it. */
  protected datedOn(d: DocumentRow): boolean {
    return typeof d.indexFields?.['document-date'] === 'string';
  }
  /** The check result as the server reports it (pending, clean, infected, failed). */
  protected status(d: DocumentRow): { label: string; icon: string; tone: string } {
    switch (d.scanStatus) {
      case 'clean':
        return { label: 'Checked', icon: 'check_circle', tone: 'ok' };
      case 'infected':
        return { label: 'Did not pass the check', icon: 'error', tone: 'bad' };
      case 'failed':
        return { label: 'Check could not finish', icon: 'warning', tone: 'warn' };
      default:
        return { label: 'Being checked', icon: 'hourglass_empty', tone: 'busy' };
    }
  }
  protected isImage(d: DocumentRow): boolean {
    return (d.contentType ?? '').startsWith('image/');
  }
  /** A short file kind for the tile (from the file name, else the content type). */
  protected ext(d: DocumentRow): string {
    const m = /\.([a-z0-9]{2,5})$/i.exec(d.title);
    if (m) return m[1]!.toUpperCase();
    const t = d.contentType ?? '';
    return t.includes('pdf') ? 'PDF' : t.startsWith('image/') ? 'IMG' : t.includes('word') ? 'DOC' : '';
  }
  protected about(d: DocumentRow): string {
    const v = d.indexFields?.['received-from'];
    return typeof v === 'string' ? v : '';
  }

  protected async open(d: DocumentRow): Promise<void> {
    try {
      const r = await this.api.documentsGet<{ url: string }>(`${d.id}/download`);
      window.open(r.url, '_blank', 'noopener');
    } catch (err) {
      this.problem.set(toProblem(err).message);
    }
  }

  /** Increment 141: the upload dialog stored and checked a file. */
  protected async uploaded(): Promise<void> {
    this.problem.set('');
    this.notice.set('Document uploaded and checked.');
    await this.load(this.subjectType(), this.subjectId());
  }

  /** Increment 161: the details dialog changed a document. */
  protected async changed(): Promise<void> {
    await this.load(this.subjectType(), this.subjectId());
  }

  protected async holdRecord(): Promise<void> {
    await this.command('Legal hold placed on all documents.', () =>
      this.api.documentsPost('legal-holds', {
        subjectType: this.subjectType(),
        subjectId: this.subjectId(),
        reason: this.holdReason.trim(),
      }),
    );
  }

  protected async releaseRecordHold(h: LegalHold): Promise<void> {
    await this.command('Legal hold released.', () =>
      this.api.documentsPost(`legal-holds/${h.id}/release`, { reason: this.releaseReason.trim() }, h.version),
    );
  }

  private async command(done: string, call: () => Promise<unknown>): Promise<void> {
    this.problem.set('');
    try {
      await call();
      this.holdReason = this.releaseReason = '';
      this.notice.set(done);
      await this.load(this.subjectType(), this.subjectId());
    } catch (err) {
      this.problem.set(toProblem(err).message);
    }
  }

  private async load(type: string, id: string): Promise<void> {
    try {
      const q = `subjectType=${type}&subjectId=${id}`;
      const [docs, holds] = await Promise.all([
        this.api.documentsGet<DocumentRow[]>(`?${q}`),
        this.api.documentsGet<LegalHold[]>(`legal-holds?${q}`).catch(() => []),
      ]);
      this.documents.set(docs);
      this.recordHolds.set(holds);
      const tables = [
        ...new Set(docs.filter((d) => this.typeOf(d)).map((d) => `document-type-${d.categoryKey}`)),
      ];
      if (tables.length) void this.codes.load(...tables);
      // The open details dialog shows the fresh row (or closes when the document was deleted).
      const shownId = this.details()?.shownId();
      if (shownId) this.details()?.refresh(docs.find((d) => d.id === shownId));
    } catch (err) {
      this.problem.set(toProblem(err).message);
    }
  }
}
