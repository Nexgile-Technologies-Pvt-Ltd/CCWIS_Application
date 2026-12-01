import {
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  effect,
  input,
  model,
  signal,
  viewChild,
} from '@angular/core';
import { DictationButtonComponent } from './dictation-button.component';

interface Tool {
  readonly key: string;
  readonly label: string;
  readonly text: string;
  /** document.execCommand command; headings use formatBlock. */
  readonly command: string;
  readonly block?: 'h1' | 'h2';
}

const TOOLS: readonly Tool[] = [
  { key: 'bold', label: 'Bold', text: 'B', command: 'bold' },
  { key: 'italic', label: 'Italic', text: 'I', command: 'italic' },
  { key: 'underline', label: 'Underline', text: 'U', command: 'underline' },
  { key: 'strike', label: 'Strike-through', text: 'S', command: 'strikeThrough' },
  { key: 'h1', label: 'Heading 1', text: 'H1', command: 'formatBlock', block: 'h1' },
  { key: 'h2', label: 'Heading 2', text: 'H2', command: 'formatBlock', block: 'h2' },
];

/**
 * Increment 148 (CJAMS NARRATIVE and History Clearance Information editors: B, I, U, S, H1, H2,
 * "Insert text here ..."). A labelled multi-line text box with a formatting toolbar; the keyboard
 * shortcuts Ctrl+B, Ctrl+I and Ctrl+U work as in any editor. The value is HTML; the server keeps only
 * these formats. Angular sanitises what is shown, and the server sanitises what is saved.
 */
@Component({
  selector: 'ccwis-rich-text',
  imports: [DictationButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ds-field">
      <span class="ds-label" [id]="id() + '-label'"
        >{{ label() }}
        @if (required()) {
          <span class="ds-req">(required)</span>
        }
      </span>
      @if (hint()) {
        <p class="ds-hint" [id]="id() + '-hint'">{{ hint() }}</p>
      }
      <div class="rte">
        <div
          class="toolbar"
          role="toolbar"
          [attr.aria-label]="label() + ' formatting'"
          [attr.aria-controls]="id()"
        >
          @for (t of tools; track t.key) {
            <button
              type="button"
              [class]="'tool ' + t.key"
              [attr.aria-pressed]="active()[t.key] ?? false"
              [attr.aria-label]="t.label"
              [title]="t.label"
              [disabled]="disabled()"
              (mousedown)="$event.preventDefault()"
              (click)="apply(t)"
            >
              <span aria-hidden="true">{{ t.text }}</span>
            </button>
          }
          <!-- CPS-009: speech to text into the box (hidden where the browser has none). -->
          <ccwis-dictation-button
            class="dictation"
            [field]="label()"
            [disabled]="disabled()"
            (heard)="dictated($event)"
          />
        </div>
        <div
          #area
          class="area"
          role="textbox"
          aria-multiline="true"
          [id]="id()"
          [attr.contenteditable]="disabled() ? 'false' : 'true'"
          [attr.aria-labelledby]="id() + '-label'"
          [attr.aria-describedby]="hint() ? id() + '-hint' : null"
          [attr.aria-required]="required() || null"
          [attr.aria-disabled]="disabled() || null"
          [attr.data-placeholder]="placeholder()"
          [innerHTML]="shown()"
          (input)="changed()"
          (keyup)="refresh()"
          (mouseup)="refresh()"
          (focus)="refresh()"
        ></div>
      </div>
    </div>
  `,
  styles: `
    .rte {
      border: 1px solid var(--border-strong, var(--border));
      border-radius: 6px;
      background: var(--bg);
    }
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem;
      padding: 0.3rem;
      border-bottom: 1px solid var(--border);
    }
    .tool {
      font: inherit;
      min-width: 2.25rem;
      min-height: 2.25rem;
      border: 1px solid transparent;
      border-radius: 4px;
      background: none;
      color: var(--text);
      cursor: pointer;
    }
    .dictation {
      margin-left: auto;
    }
    .tool:hover {
      background: color-mix(in srgb, var(--primary) 8%, var(--bg));
    }
    .tool[aria-pressed='true'] {
      border-color: var(--primary);
      background: color-mix(in srgb, var(--primary) 12%, var(--bg));
    }
    .bold {
      font-weight: 700;
    }
    .italic {
      font-style: italic;
    }
    .underline {
      text-decoration: underline;
    }
    .strike {
      text-decoration: line-through;
    }
    .area {
      min-height: 9rem;
      padding: 0.6rem 0.75rem;
      overflow-wrap: anywhere;
    }
    .area:focus {
      outline: 3px solid var(--focus, var(--primary));
      outline-offset: 1px;
    }
    .area:empty::before {
      content: attr(data-placeholder);
      color: var(--muted);
    }
    .area :is(h1, h2) {
      margin: 0.4rem 0;
    }
    .area h1 {
      font-size: 1.35rem;
    }
    .area h2 {
      font-size: 1.15rem;
    }
    .area p {
      margin: 0 0 0.4rem;
    }
  `,
})
export class RichTextComponent {
  /** The editor's id; its label and hint take `<id>-label` and `<id>-hint`. */
  readonly id = input.required<string>();
  readonly label = input.required<string>();
  readonly hint = input('');
  readonly required = input(false);
  readonly disabled = input(false);
  readonly placeholder = input('Insert text here ...');
  /** The HTML; two-way bound. */
  readonly value = model<string>('');
  protected readonly tools = TOOLS;
  protected readonly active = signal<Record<string, boolean>>({});
  /** What the box renders: set only when the value changes from outside, so typing keeps the caret. */
  protected readonly shown = signal('');
  private emitted: string | null = null;
  private readonly area = viewChild.required<ElementRef<HTMLDivElement>>('area');

  constructor() {
    effect(() => {
      const v = this.value() ?? '';
      if (v !== this.emitted) this.shown.set(v);
    });
  }

  protected apply(t: Tool): void {
    const el = this.area().nativeElement;
    el.focus();
    if (t.block) {
      const current = String(document.queryCommandValue('formatBlock')).toLowerCase();
      document.execCommand('formatBlock', false, current === t.block ? 'p' : t.block);
    } else document.execCommand(t.command);
    this.changed();
  }

  /** CPS-009: dictated words go where the caret is in the box, else at its end. */
  protected dictated(text: string): void {
    const el = this.area().nativeElement;
    el.focus();
    const sel = window.getSelection();
    if (sel && !(sel.anchorNode && el.contains(sel.anchorNode))) {
      const range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
    }
    const before = el.textContent ?? '';
    document.execCommand('insertText', false, (before && !/\s$/.test(before) ? ' ' : '') + text);
    this.changed();
  }

  protected changed(): void {
    const el = this.area().nativeElement;
    const html = el.textContent?.trim() ? el.innerHTML : '';
    this.emitted = html;
    this.value.set(html);
    this.refresh();
  }

  protected refresh(): void {
    const block = String(document.queryCommandValue('formatBlock')).toLowerCase();
    this.active.set({
      bold: document.queryCommandState('bold'),
      italic: document.queryCommandState('italic'),
      underline: document.queryCommandState('underline'),
      strike: document.queryCommandState('strikeThrough'),
      h1: block === 'h1',
      h2: block === 'h2',
    });
  }
}

/**
 * Increment 148: rich text shown read-only (sanitised by the server, and by Angular when bound), or
 * the plain text of a record saved before the editor existed.
 */
@Component({
  selector: 'ccwis-rich-text-view',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (html()) {
      <div class="rt" [innerHTML]="html()"></div>
    } @else {
      <p class="plain">{{ text() || empty() }}</p>
    }
  `,
  styles: `
    .plain {
      white-space: pre-wrap;
    }
    .rt :is(h1, h2) {
      margin: 0.4rem 0;
    }
    .rt h1 {
      font-size: 1.35rem;
    }
    .rt h2 {
      font-size: 1.15rem;
    }
  `,
})
export class RichTextViewComponent {
  readonly html = input<string | null | undefined>(null);
  readonly text = input<string | null | undefined>(null);
  readonly empty = input('Not recorded.');
}

/** Plain text (a narrative saved before increment 148) as HTML the editor can show. */
export function plainAsHtml(text: string | null | undefined): string {
  const t = text?.trim();
  if (!t) return '';
  return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r?\n/g, '<br>');
}
