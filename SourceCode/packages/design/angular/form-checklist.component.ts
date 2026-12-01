import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import {
  cellKey,
  type ChecklistDocument,
  checklistRow,
  documentRequired,
  type FieldDefinition,
  type GridRow,
} from '@ccwis/engine-forms';
import { withDocument } from './form-stepper';
import { IconComponent } from './icon.component';

/**
 * Increment 203 (A-18): a required-documents checklist field. Each document has a Received box
 * (its id is `<field>.<document>.received`, the key of its missing-required error) and, when the
 * field allows uploads, an Upload button that asks the host (`upload`); the host stores the file
 * and attaches it through the request the form renderer passes on.
 */
@Component({
  selector: 'ds-doc-checklist',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <fieldset>
      <legend>{{ field().label }}</legend>
      <ul class="docs">
        @for (d of docs(); track d.key) {
          @let row = rowOf(d.key);
          <li [class.has-error]="errorFor()(key(d.key))">
            <label class="check">
              <input
                type="checkbox"
                [id]="idPrefix() + '-' + key(d.key)"
                [checked]="row['received'] === true"
                [disabled]="readOnly()"
                [attr.aria-invalid]="!!errorFor()(key(d.key)) || null"
                [attr.aria-describedby]="
                  errorFor()(key(d.key)) ? idPrefix() + '-' + key(d.key) + '-error' : null
                "
                (change)="tick(d.key, $any($event.target).checked)"
              />
              <span
                >{{ d.label }} received
                @if (isRequired(d)) {
                  <span class="req">(required)</span>
                }
              </span>
            </label>
            @if (errorFor()(key(d.key)); as message) {
              <p class="error" [id]="idPrefix() + '-' + key(d.key) + '-error'">{{ message }}</p>
            }
            <div class="file">
              @if (row['name']) {
                <span class="attached"><ds-icon name="attach_file" [size]="16" />{{ row['name'] }}</span>
              }
              @if (field().uploads && !readOnly()) {
                <button type="button" class="btn small" (click)="upload.emit(d)">
                  <ds-icon name="file_upload" [size]="16" />
                  {{ row['document'] ? 'Replace' : 'Upload' }}<span class="sr-only"> {{ d.label }}</span>
                </button>
              }
            </div>
          </li>
        }
      </ul>
    </fieldset>
  `,
  styleUrls: ['./form-fields.css'],
  styles: `
    .docs {
      list-style: none;
      margin: 0.25rem 0 0;
      padding: 0;
    }
    li {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.25rem 1rem;
      padding: 0.25rem 0;
      border-bottom: 1px solid var(--border);
    }
    li .error {
      flex-basis: 100%;
    }
    .file {
      display: flex;
      align-items: center;
      gap: 0.75rem;
    }
    .attached {
      display: inline-flex;
      align-items: center;
      gap: 0.25rem;
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .btn.small {
      display: inline-flex;
      align-items: center;
      gap: 0.25rem;
    }
  `,
})
export class DocChecklistComponent {
  readonly field = input.required<FieldDefinition>();
  readonly rows = input<readonly GridRow[]>([]);
  readonly idPrefix = input.required<string>();
  readonly errorFor = input.required<(key: string) => string | null>();
  readonly readOnly = input(false);
  readonly rowsChange = output<GridRow[]>();
  /** The worker asked to upload a file for this document. */
  readonly upload = output<ChecklistDocument>();

  protected readonly docs = computed(() => this.field().documents ?? []);

  protected key(doc: string): string {
    return cellKey(this.field().key, doc, 'received');
  }

  protected rowOf(doc: string): GridRow {
    return checklistRow(this.rows(), doc);
  }

  protected isRequired(doc: ChecklistDocument): boolean {
    return documentRequired(this.field(), doc);
  }

  protected tick(doc: string, received: boolean): void {
    this.rowsChange.emit(withDocument(this.rows(), doc, { received }));
  }
}
