import {
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  effect,
  input,
  output,
  viewChild,
} from '@angular/core';

/**
 * A drawn signature (increment 70, D-3; moved to the design system in increment 146 so the form
 * renderer's SAFE-C signature grid reuses it): a canvas the signer draws on with a finger, pen or
 * mouse. It emits a PNG data URL, or null when cleared; `value` redraws a saved signature.
 */
@Component({
  selector: 'ds-signature-pad',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <canvas
      #pad
      [attr.width]="width()"
      [attr.height]="height()"
      role="img"
      [attr.aria-label]="label()"
      (pointerdown)="start($event)"
      (pointermove)="move($event)"
      (pointerup)="end()"
      (pointerleave)="end()"
    ></canvas>
    <button type="button" class="ds-btn small" (click)="clear()">
      Clear the drawing<span class="sr-only"> ({{ label() }})</span>
    </button>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
      align-items: flex-start;
    }
    canvas {
      max-width: 100%;
      touch-action: none;
      border: 1px solid var(--text);
      border-radius: var(--radius);
      background: var(--bg);
    }
  `,
})
export class SignaturePadComponent {
  readonly label = input('Signature drawing area');
  readonly width = input(480);
  readonly height = input(140);
  /** A saved signature (PNG data URL) to show on the pad. */
  readonly value = input<string | null>(null);
  readonly drawn = output<string | null>();
  private readonly pad = viewChild.required<ElementRef<HTMLCanvasElement>>('pad');
  private drawing = false;
  private dirty = false;
  private shown: string | null = null;

  constructor() {
    effect(() => {
      const v = this.value();
      const c = this.pad().nativeElement;
      if (!v || v === this.shown) return;
      this.shown = v;
      const img = new Image();
      img.onload = () => this.ctx()?.drawImage(img, 0, 0, c.width, c.height);
      img.src = v;
    });
  }

  private ctx(): CanvasRenderingContext2D | null {
    return this.pad().nativeElement.getContext('2d');
  }

  private point(e: PointerEvent): [number, number] {
    const c = this.pad().nativeElement;
    const r = c.getBoundingClientRect();
    return [((e.clientX - r.left) * c.width) / r.width, ((e.clientY - r.top) * c.height) / r.height];
  }

  protected start(e: PointerEvent): void {
    const ctx = this.ctx();
    if (!ctx) return;
    this.drawing = true;
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.strokeStyle = getComputedStyle(this.pad().nativeElement).color || 'black';
    ctx.beginPath();
    ctx.moveTo(...this.point(e));
  }

  protected move(e: PointerEvent): void {
    if (!this.drawing) return;
    const ctx = this.ctx();
    if (!ctx) return;
    ctx.lineTo(...this.point(e));
    ctx.stroke();
    this.dirty = true;
  }

  protected end(): void {
    if (!this.drawing) return;
    this.drawing = false;
    if (!this.dirty) return;
    this.shown = this.pad().nativeElement.toDataURL('image/png');
    this.drawn.emit(this.shown);
  }

  protected clear(): void {
    const c = this.pad().nativeElement;
    this.ctx()?.clearRect(0, 0, c.width, c.height);
    this.dirty = false;
    this.shown = null;
    this.drawn.emit(null);
  }
}
