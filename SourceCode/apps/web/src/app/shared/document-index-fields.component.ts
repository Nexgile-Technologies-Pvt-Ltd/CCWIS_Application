import { ChangeDetectionStrategy, Component, effect, inject, input, model } from '@angular/core';
import type { IndexField, IndexValues, PersonOption } from './documents-types';
import { CodeLabels } from './labels';
import { MultiCheckComponent } from './multi-check.component';

/**
 * Increment 161: the index fields of a document category (configuration `documents.index-fields`),
 * for the upload dialog and the document details. Dates, text, a code from the field's code table,
 * the record's people the document is about, and keywords separated by commas. The server checks
 * every value again.
 */
@Component({
  selector: 'ccwis-document-index-fields',
  imports: [MultiCheckComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (f of fields(); track f.field) {
      @switch (f.type) {
        @case ('persons') {
          @if (people().length) {
            <ccwis-multi-check
              [label]="f.label"
              [idPrefix]="idPrefix() + '-' + f.field"
              [options]="people()"
              [value]="list(f.field)"
              (valueChange)="set(f.field, $event)"
            />
          }
        }
        @case ('code') {
          <div class="ds-field">
            <label [for]="idPrefix() + '-' + f.field"
              >{{ f.label }}{{ f.required ? ' (required)' : '' }}</label
            >
            <select
              [id]="idPrefix() + '-' + f.field"
              [value]="text(f.field)"
              (change)="set(f.field, $any($event.target).value)"
            >
              <option value="">Not recorded</option>
              @for (o of codes.options(f.codeTable ?? ''); track o.key) {
                <option [value]="o.key" [selected]="o.key === text(f.field)">{{ o.label }}</option>
              }
            </select>
          </div>
        }
        @default {
          <div class="ds-field">
            <label [for]="idPrefix() + '-' + f.field"
              >{{ f.label }}{{ f.required ? ' (required)' : '' }}</label
            >
            @if (f.type === 'keywords') {
              <p class="ds-muted hint" [id]="idPrefix() + '-' + f.field + '-hint'">
                Separate keywords with commas.
              </p>
            }
            <input
              [id]="idPrefix() + '-' + f.field"
              [type]="f.type === 'date' ? 'date' : 'text'"
              [attr.maxlength]="f.type === 'text' ? 200 : null"
              [attr.aria-describedby]="f.type === 'keywords' ? idPrefix() + '-' + f.field + '-hint' : null"
              [value]="text(f.field)"
              (input)="set(f.field, $any($event.target).value)"
            />
          </div>
        }
      }
    }
  `,
  styles: `
    .hint {
      margin: 0.15rem 0;
      font-size: 0.9rem;
    }
  `,
})
export class DocumentIndexFieldsComponent {
  protected readonly codes = inject(CodeLabels);
  readonly fields = input<readonly IndexField[]>([]);
  readonly people = input<readonly PersonOption[]>([]);
  readonly idPrefix = input.required<string>();
  readonly values = model<IndexValues>({});

  constructor() {
    effect(() => {
      const tables = this.fields()
        .map((f) => f.codeTable)
        .filter((t): t is string => Boolean(t));
      if (tables.length) void this.codes.load(...tables);
    });
  }

  protected text(field: string): string {
    const v = this.values()[field];
    return typeof v === 'string' ? v : '';
  }

  protected list(field: string): string[] {
    const v = this.values()[field];
    return Array.isArray(v) ? v : [];
  }

  protected set(field: string, value: string | string[]): void {
    this.values.set({ ...this.values(), [field]: value });
  }
}
