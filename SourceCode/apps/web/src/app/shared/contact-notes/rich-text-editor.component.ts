import {
  type AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { RichNote } from './contact-note';
import { domToNote, noteToDom } from './rich-text';

type Command =
  'bold' | 'italic' | 'underline' | 'strikeThrough' | 'insertOrderedList' | 'insertUnorderedList';

/**
 * Increment 150 (CJAMS Notes * editor, v1 f0132 @38m20s: B, I, U, S, numbered and bulleted lists,
 * Heading, alignment). An accessible editable region: a labelled multi-line textbox with a toolbar
 * whose toggle buttons say whether they are on (aria-pressed). Keyboard shortcuts are the browser's
 * own (Ctrl+B, Ctrl+I, Ctrl+U). Pasted content is inserted as plain text. The content is kept as a
 * rich note (structure only), never as HTML.
 */
@Component({
  selector: 'ccwis-rich-text-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="rte" [class.invalid]="invalid()">
      <div class="bar" role="toolbar" [attr.aria-label]="'Format ' + label()" [attr.aria-controls]="id()">
        @for (b of toggles; track b.cmd) {
          <button
            type="button"
            class="tool"
            [attr.aria-pressed]="state()[b.cmd] ? 'true' : 'false'"
            [attr.aria-label]="b.label"
            [disabled]="readonly()"
            (mousedown)="$event.preventDefault()"
            (click)="run(b.cmd)"
          >
            <span aria-hidden="true" [class]="b.cls">{{ b.text }}</span>
          </button>
        }
        <label class="sr-only" [for]="id() + '-style'">Text style</label>
        <select
          class="style"
          [id]="id() + '-style'"
          [disabled]="readonly()"
          [value]="state()['heading'] ? 'h3' : 'p'"
          (change)="block($any($event.target).value)"
        >
          <option value="p">Paragraph</option>
          <option value="h3">Heading</option>
        </select>
        @for (a of aligns; track a.cmd) {
          <button
            type="button"
            class="tool"
            [attr.aria-pressed]="state()[a.cmd] ? 'true' : 'false'"
            [disabled]="readonly()"
            (mousedown)="$event.preventDefault()"
            (click)="run(a.cmd)"
          >
            {{ a.label }}
          </button>
        }
      </div>
      <div
        #area
        class="area"
        role="textbox"
        aria-multiline="true"
        [id]="id()"
        [attr.aria-labelledby]="labelledBy()"
        [attr.aria-describedby]="describedBy() || null"
        [attr.aria-required]="required() ? 'true' : null"
        [attr.aria-invalid]="invalid() ? 'true' : null"
        [attr.aria-readonly]="readonly() ? 'true' : null"
        [attr.contenteditable]="readonly() ? 'false' : 'true'"
        [attr.data-placeholder]="'Type here...'"
        tabindex="0"
        (input)="changedContent()"
        (keyup)="refresh()"
        (mouseup)="refresh()"
        (focus)="refresh()"
        (paste)="paste($event)"
      ></div>
    </div>
  `,
  styles: `
    .rte {
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--bg);
    }
    .rte.invalid {
      border-color: var(--error, var(--border));
      border-width: 2px;
    }
    .bar {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem;
      padding: 0.35rem;
      border-bottom: 1px solid var(--border);
    }
    .tool,
    .style {
      font: inherit;
      min-width: 2.25rem;
      min-height: 2.25rem;
      padding: 0.15rem 0.5rem;
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--bg);
      color: var(--text);
      cursor: pointer;
    }
    .tool[aria-pressed='true'] {
      background: var(--primary);
      color: var(--bg);
      border-color: var(--primary);
    }
    .b {
      font-weight: 700;
    }
    .i {
      font-style: italic;
    }
    .u {
      text-decoration: underline;
    }
    .s {
      text-decoration: line-through;
    }
    .area {
      min-height: 9rem;
      padding: 0.5rem 0.75rem;
      color: var(--text);
      overflow-wrap: anywhere;
    }
    .area:focus {
      outline: 3px solid var(--focus, var(--primary));
      outline-offset: -3px;
    }
    .area:empty::before {
      content: attr(data-placeholder);
      color: var(--muted);
    }
  `,
})
export class RichTextEditorComponent implements AfterViewInit {
  readonly id = input.required<string>();
  /** The visible label's id (aria-labelledby) and its text (toolbar name). */
  readonly labelledBy = input.required<string>();
  readonly label = input('notes');
  readonly describedBy = input('');
  readonly required = input(false);
  readonly invalid = input(false);
  readonly readonly = input(false);
  /** The note to show when the editor opens (later changes come from the user). */
  readonly initial = input<{ note: RichNote | null; text: string }>({ note: null, text: '' });
  readonly changed = output<{ note: RichNote | null; text: string }>();

  protected readonly toggles: { cmd: Command; label: string; text: string; cls: string }[] = [
    { cmd: 'bold', label: 'Bold', text: 'B', cls: 'b' },
    { cmd: 'italic', label: 'Italic', text: 'I', cls: 'i' },
    { cmd: 'underline', label: 'Underline', text: 'U', cls: 'u' },
    { cmd: 'strikeThrough', label: 'Strikethrough', text: 'S', cls: 's' },
    { cmd: 'insertOrderedList', label: 'Numbered list', text: '1.', cls: '' },
    { cmd: 'insertUnorderedList', label: 'Bulleted list', text: '•', cls: '' },
  ];
  protected readonly aligns = [
    { cmd: 'justifyLeft', label: 'Align left' },
    { cmd: 'justifyCenter', label: 'Center' },
    { cmd: 'justifyRight', label: 'Align right' },
    { cmd: 'justifyFull', label: 'Justify' },
  ] as const;
  protected readonly state = signal<Record<string, boolean>>({});
  private readonly area = viewChild.required<ElementRef<HTMLDivElement>>('area');

  ngAfterViewInit(): void {
    const v = this.initial();
    noteToDom(this.area().nativeElement, v.note, v.text);
    if (!v.note && !v.text) this.area().nativeElement.replaceChildren();
  }

  /** Replaces the content (a reloaded note). */
  load(note: RichNote | null, text: string): void {
    noteToDom(this.area().nativeElement, note, text);
  }

  protected run(cmd: string): void {
    this.area().nativeElement.focus();
    // execCommand is the only editing primitive every browser supports on contenteditable.
    document.execCommand('styleWithCSS', false, 'false');
    document.execCommand(cmd, false);
    this.changedContent();
  }

  protected block(tag: string): void {
    this.area().nativeElement.focus();
    document.execCommand('formatBlock', false, tag);
    this.changedContent();
  }

  protected paste(e: ClipboardEvent): void {
    e.preventDefault();
    document.execCommand('insertText', false, e.clipboardData?.getData('text/plain') ?? '');
  }

  protected changedContent(): void {
    const note = domToNote(this.area().nativeElement);
    const text = this.area().nativeElement.innerText.trim();
    this.changed.emit({ note, text: note ? text : '' });
    this.refresh();
  }

  protected refresh(): void {
    const s: Record<string, boolean> = {};
    for (const c of [...this.toggles.map((t) => t.cmd), ...this.aligns.map((a) => a.cmd)])
      s[c] = document.queryCommandState(c);
    s['heading'] = /^h[1-6]$/i.test(String(document.queryCommandValue('formatBlock')));
    this.state.set(s);
  }
}
