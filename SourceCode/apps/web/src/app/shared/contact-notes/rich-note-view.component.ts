import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { RichNote } from './contact-note';

/** Increment 150: a saved rich note, rendered from its structure (never as HTML). */
@Component({
  selector: 'ccwis-rich-note-view',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-template #spans let-line>
      @for (s of line; track $index) {
        <span [class.b]="s.b" [class.i]="s.i" [class.u]="s.u" [class.s]="s.s">{{ s.text }}</span>
      }
    </ng-template>
    @if (note(); as n) {
      @for (b of n.blocks; track $index) {
        @switch (b.type) {
          @case ('h') {
            <p class="h" [style.text-align]="b.align ?? null">
              <ng-container *ngTemplateOutlet="spans; context: { $implicit: b.lines[0] }" />
            </p>
          }
          @case ('ul') {
            <ul [style.text-align]="b.align ?? null">
              @for (l of b.lines; track $index) {
                <li><ng-container *ngTemplateOutlet="spans; context: { $implicit: l }" /></li>
              }
            </ul>
          }
          @case ('ol') {
            <ol [style.text-align]="b.align ?? null">
              @for (l of b.lines; track $index) {
                <li><ng-container *ngTemplateOutlet="spans; context: { $implicit: l }" /></li>
              }
            </ol>
          }
          @default {
            <p [style.text-align]="b.align ?? null">
              <ng-container *ngTemplateOutlet="spans; context: { $implicit: b.lines[0] }" />
            </p>
          }
        }
      }
    } @else {
      <p class="plain">{{ text() }}</p>
    }
  `,
  styles: `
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
    .u.s {
      text-decoration: underline line-through;
    }
    .h {
      font-weight: 700;
      font-size: 1.1rem;
    }
    .plain {
      white-space: pre-wrap;
    }
    p {
      margin: 0.25rem 0;
    }
  `,
  imports: [NgTemplateOutlet],
})
export class RichNoteViewComponent {
  readonly note = input<RichNote | null>(null);
  readonly text = input('');
}
