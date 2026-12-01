import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  model,
  type OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { CcwisApi } from '../core/api/ccwis-api';
import type { RequiredDocumentView } from '../core/api/casework-assessment-types';
import { DocumentUploadDialogComponent } from './document-upload-dialog.component';

interface CaseDocument {
  id: string;
  title: string;
  categoryKey: string;
}

/**
 * Increment 201 (A-18): the documents checklist of an assessment form. Each item says whether a
 * document of its category is attached; the worker uploads one from the form (the documents module's
 * upload, filed on the case with title, category and the category's index fields) or attaches one the
 * case already has. The attached ids are saved with the assessment; a required item missing refuses
 * the submission on the server.
 */
@Component({
  selector: 'ccwis-assessment-documents',
  imports: [DocumentUploadDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (items().length) {
      <fieldset class="docs">
        <legend>Documents</legend>
        <ul class="list">
          @for (d of items(); track d.document) {
            @let have = attachedOf(d.category);
            <li>
              <span class="state" [class.ok]="have.length">
                {{ have.length ? 'Attached:' : d.required ? 'Missing (required):' : 'Not attached:' }}
              </span>
              <strong>{{ d.label }}</strong>
              @for (h of have; track h.id) {
                <span class="ds-muted"> · {{ h.title }}</span>
                <button type="button" class="ds-btn small danger" (click)="detach(h.id)">
                  Remove<span class="sr-only"> {{ h.title }} from {{ d.label }}</span>
                </button>
              }
              <span class="row">
                @if (choices(d.category).length) {
                  <label class="sr-only" [for]="id + '-' + d.document"
                    >Attach a case document as {{ d.label }}</label
                  >
                  <select [id]="id + '-' + d.document" (change)="attachFrom($event)">
                    <option value="">Attach a case document…</option>
                    @for (o of choices(d.category); track o.id) {
                      <option [value]="o.id">{{ o.title }}</option>
                    }
                  </select>
                }
                <button type="button" class="ds-btn small" (click)="upload(d)">
                  Upload<span class="sr-only"> {{ d.label }}</span>
                </button>
              </span>
            </li>
          }
        </ul>
      </fieldset>
      <ccwis-document-upload-dialog
        #dialog
        [subjectType]="subjectType()"
        [subjectId]="subjectId()"
        [defaultCategory]="category()"
        (uploaded)="uploaded($event)"
      />
    }
  `,
  styles: `
    .docs {
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 0.5rem 0.75rem;
      margin: 0.5rem 0;
    }
    .list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }
    .state {
      font-weight: 600;
      margin-right: 0.25rem;
    }
    .state.ok {
      color: var(--success, inherit);
    }
    .row {
      display: inline-flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      margin-left: 0.5rem;
    }
  `,
})
export class AssessmentDocumentsComponent implements OnInit {
  private static next = 0;
  private readonly api = inject(CcwisApi);
  readonly items = input<readonly RequiredDocumentView[]>([]);
  /** e.g. investigation.case or casework.service-case. */
  readonly subjectType = input.required<string>();
  readonly subjectId = input.required<string>();
  /** The attached case documents (saved with the assessment). */
  readonly attached = model<readonly string[]>([]);

  protected readonly id = `adoc-${AssessmentDocumentsComponent.next++}`;
  protected readonly documents = signal<CaseDocument[]>([]);
  protected readonly category = signal('case-records');
  private readonly dialog = viewChild<DocumentUploadDialogComponent>('dialog');
  private readonly byId = computed(() => new Map(this.documents().map((d) => [d.id, d])));

  async ngOnInit(): Promise<void> {
    await this.reload();
  }

  private async reload(): Promise<void> {
    if (!this.items().length) return;
    const rows = await this.api
      .documentsGet<CaseDocument[]>(`?subjectType=${this.subjectType()}&subjectId=${this.subjectId()}`)
      .catch(() => []);
    this.documents.set(rows);
  }

  protected attachedOf(category: string): CaseDocument[] {
    return this.attached()
      .map((id) => this.byId().get(id))
      .filter((d): d is CaseDocument => !!d && d.categoryKey === category);
  }

  protected choices(category: string): CaseDocument[] {
    return this.documents().filter((d) => d.categoryKey === category && !this.attached().includes(d.id));
  }

  protected attachFrom(e: Event): void {
    const el = e.target as HTMLSelectElement;
    if (el.value) this.attached.set([...this.attached(), el.value]);
    el.value = '';
  }

  protected detach(id: string): void {
    this.attached.set(this.attached().filter((x) => x !== id));
  }

  protected upload(d: RequiredDocumentView): void {
    this.category.set(d.category);
    // The dialog reads its default category when it opens (after this change is applied).
    setTimeout(() => this.dialog()?.open());
  }

  protected async uploaded(id: string): Promise<void> {
    await this.reload();
    this.attached.set([...this.attached(), id]);
  }
}
