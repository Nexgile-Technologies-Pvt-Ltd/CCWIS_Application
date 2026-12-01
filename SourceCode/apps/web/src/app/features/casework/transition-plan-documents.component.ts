import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IconComponent, shortDate } from '@ccwis/design/angular';
import { toProblem } from '../../core/api/api';
import { CcwisApi } from '../../core/api/ccwis-api';
import type { TransitionPlanOption, TransitionPlanVersion } from '../../core/api/transition-plan-types';
import { DocumentUploadDialogComponent } from '../../shared/document-upload-dialog.component';

/** The subcategory the "Youth's Signature obtained on original document" box needs. */
export const YOUTH_SIGNED = 'youth-signed';
export const YOUTH_SIGNED_MESSAGE = 'Please select Youth signed document';

/**
 * Increment 240 (B14 YTP MEETING): the Documents UPLOAD grid, DOCUMENT NAME / DOCUMENT TITLE /
 * DOCUMENT DATE / CATEGORY / SUBCATEGORY / ACTION. The file goes through the documents module's
 * upload (filed on the service case); the plan keeps the reference with its title and subcategory.
 * When the youth signed the original document, a "Youth signed document" must be uploaded: "Please
 * select Youth signed document".
 */
@Component({
  selector: 'ccwis-transition-plan-documents',
  imports: [FormsModule, IconComponent, DocumentUploadDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="docs" aria-labelledby="ytp-docs-h">
      <h5 id="ytp-docs-h">Documents UPLOAD</h5>
      <div class="grid-wrap" tabindex="0" role="region" aria-labelledby="ytp-docs-cap">
        <table class="grid">
          <caption id="ytp-docs-cap">
            Uploaded documents
          </caption>
          <thead>
            <tr>
              <th scope="col">DOCUMENT NAME</th>
              <th scope="col">DOCUMENT TITLE</th>
              <th scope="col">DOCUMENT DATE</th>
              <th scope="col">CATEGORY</th>
              <th scope="col">SUBCATEGORY</th>
              <th scope="col">ACTION</th>
            </tr>
          </thead>
          <tbody>
            @for (d of plan().documents; track d.documentId) {
              <tr>
                <td>{{ d.name }}</td>
                <td>{{ d.title }}</td>
                <td>{{ date(d.date) }}</td>
                <td>{{ d.categoryLabel }}</td>
                <td>{{ d.subcategoryLabel }}</td>
                <td>
                  @if (canEdit()) {
                    <button
                      type="button"
                      class="ds-btn small danger"
                      [disabled]="busy()"
                      (click)="remove(d.documentId)"
                    >
                      Remove<span class="sr-only"> {{ d.title }}</span>
                    </button>
                  } @else {
                    —
                  }
                </td>
              </tr>
            } @empty {
              <tr>
                <td colspan="6" class="ds-muted">No documents uploaded.</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      @if (missingSigned()) {
        <p class="ds-error" id="ytp-docs-msg">
          <ds-icon name="warning" [size]="16" /> {{ youthSignedMessage }}
        </p>
      }
      @if (canEdit()) {
        <div class="row">
          <div class="ds-field">
            <label for="ytp-doc-title">Document title <span class="ds-req">(required)</span></label>
            <input id="ytp-doc-title" name="docTitle" maxlength="200" [(ngModel)]="title" />
          </div>
          <div class="ds-field">
            <label for="ytp-doc-sub">Subcategory <span class="ds-req">(required)</span></label>
            <select id="ytp-doc-sub" name="docSub" [(ngModel)]="subcategory">
              @for (o of subcategories(); track o.key) {
                <option [value]="o.key">{{ o.label }}</option>
              }
            </select>
          </div>
          <button type="button" class="ds-btn" [disabled]="busy() || !title.trim()" (click)="upload()">
            <ds-icon name="file_upload" [size]="18" /> Upload document
          </button>
        </div>
        @if (problem()) {
          <p class="ds-error" role="alert">{{ problem() }}</p>
        }
        <ccwis-document-upload-dialog
          [subjectType]="'casework.service-case'"
          [subjectId]="caseId()"
          defaultCategory="signed-agreements"
          (uploaded)="attach($event)"
        />
      }
    </section>
  `,
  styles: `
    .docs {
      margin-top: var(--space-4);
    }
    h5 {
      margin: 0 0 var(--space-2);
      font-size: var(--text-base, 1rem);
    }
    .grid-wrap {
      overflow-x: auto;
      max-width: 100%;
    }
    .grid {
      border-collapse: collapse;
      width: 100%;
    }
    .grid caption {
      text-align: start;
      font-weight: 600;
      padding-bottom: var(--space-1);
    }
    .grid th,
    .grid td {
      border-bottom: 1px solid var(--border);
      padding: var(--space-1) var(--space-2);
      text-align: start;
      vertical-align: top;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-3);
      align-items: flex-end;
      margin-top: var(--space-3);
    }
  `,
})
export class TransitionPlanDocumentsComponent {
  private readonly api = inject(CcwisApi);
  readonly caseId = input.required<string>();
  readonly plan = input.required<TransitionPlanVersion>();
  readonly subcategories = input<readonly TransitionPlanOption[]>([]);
  readonly canEdit = input(false);
  readonly changed = output<string>();
  private readonly dialog = viewChild(DocumentUploadDialogComponent);

  protected readonly busy = signal(false);
  protected readonly problem = signal('');
  protected readonly date = shortDate;
  protected readonly youthSignedMessage = YOUTH_SIGNED_MESSAGE;
  protected title = '';
  protected subcategory = YOUTH_SIGNED;

  /** The youth signed the original, and no youth signed document is uploaded yet. */
  protected readonly missingSigned = computed(() => {
    const p = this.plan();
    return (
      p.sections['meeting']?.['youthSignedOriginal'] === true &&
      !p.documents.some((d) => d.subcategory === YOUTH_SIGNED)
    );
  });

  protected upload(): void {
    this.problem.set('');
    this.dialog()?.open();
  }

  protected async attach(documentId: string): Promise<void> {
    await this.run('Document uploaded successfully', () =>
      this.api.casework(`transition-plans/${this.plan().id}/documents`, {
        documentId,
        title: this.title.trim(),
        subcategory: this.subcategory,
      }),
    );
    this.title = '';
  }

  protected remove(documentId: string): Promise<void> {
    return this.run('Document removed from the plan', () =>
      this.api.caseworkDelete(
        `transition-plans/${this.plan().id}/documents/${documentId}`,
        this.plan().version,
      ),
    );
  }

  private async run(done: string, work: () => Promise<unknown>): Promise<void> {
    this.busy.set(true);
    try {
      await work();
      this.changed.emit(done);
    } catch (err) {
      this.problem.set(toProblem(err).message);
    } finally {
      this.busy.set(false);
    }
  }
}
