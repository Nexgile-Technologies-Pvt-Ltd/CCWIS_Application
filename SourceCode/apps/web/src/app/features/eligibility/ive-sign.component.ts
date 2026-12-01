import { ChangeDetectionStrategy, Component, input, type OnChanges, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ChecklistComponent, IconComponent, SignaturePadComponent } from '@ccwis/design/angular';

/** What the sign card sends: the specialist's narrative, or the supervisor's decision and comments. */
export interface IveSigned {
  readonly narrative: string;
  readonly signature: string | null;
  readonly signedOn: string;
  readonly decision?: 'approve' | 'reject';
  readonly comments?: string;
}

/**
 * Sending and approving with a signature (increment 170; FD 11 img17, img43 "IV-E Specialist
 * SIGNATURE", img15, img27 "IV-E Supervisor SIGNATURE"): the narrative (the supervisor reads it and
 * comments), the signature drawn on the pad and the date, both required by the agency setting.
 */
@Component({
  selector: 'ccwis-ive-sign',
  imports: [FormsModule, ChecklistComponent, IconComponent, SignaturePadComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './ive-page.component.css',
  template: `
    <section class="ds-card ds-banded block" [attr.aria-labelledby]="id + '-h'">
      <header>
        <h2 [id]="id + '-h'">{{ heading() }}</h2>
      </header>
      <div class="ds-card-body">
        @if (checks().length) {
          <ds-checklist [items]="checks()" />
        }
        @if (review()) {
          <h3 class="h3">IV-E Specialist narrative</h3>
          <p>{{ narrative() || 'No narrative' }}</p>
          <div class="ds-field">
            <label [for]="id + '-c'">Comments</label>
            <textarea [id]="id + '-c'" rows="3" [(ngModel)]="comments"></textarea>
          </div>
        } @else {
          <div class="ds-field">
            <label [for]="id + '-n'">IV-E Specialist narrative <span class="ds-req">(required)</span></label>
            <textarea [id]="id + '-n'" rows="4" [(ngModel)]="text"></textarea>
          </div>
        }
        <p class="h3">{{ who() }} signature <span class="ds-req">(required)</span></p>
        <ds-signature-pad
          [label]="who() + ' signature drawing area'"
          [width]="360"
          [height]="110"
          (drawn)="signature = $event"
        />
        <div class="ds-field">
          <label [for]="id + '-d'">Date <span class="ds-req">(required)</span></label>
          <input [id]="id + '-d'" type="date" [(ngModel)]="signedOn" />
        </div>
        <div class="inline">
          @if (review()) {
            <button type="button" class="ds-btn primary" [disabled]="busy()" (click)="emit('approve')">
              <ds-icon name="check" [size]="18" /> Approve
            </button>
            <button type="button" class="ds-btn" [disabled]="busy()" (click)="emit('reject')">Reject</button>
          } @else {
            <button
              type="button"
              class="ds-btn primary"
              [disabled]="busy() || !canSend() || text.trim().length < 10"
              (click)="emit()"
            >
              <ds-icon name="send" [size]="18" /> Send for approval
            </button>
          }
        </div>
      </div>
    </section>
  `,
})
export class IveSignComponent implements OnChanges {
  readonly heading = input.required<string>();
  readonly who = input.required<string>();
  readonly checks = input<readonly { key: string; label: string; met: boolean; detail: string }[]>([]);
  readonly narrative = input('');
  readonly review = input(false);
  readonly busy = input(false);
  readonly canSend = input(true);
  readonly send = output<IveSigned>();
  protected readonly id = `sg${Math.random().toString(36).slice(2, 7)}`;
  protected text = '';
  protected comments = '';
  protected signature: string | null = null;
  protected signedOn = '';

  ngOnChanges(): void {
    this.text ||= this.narrative();
  }

  protected emit(decision?: 'approve' | 'reject'): void {
    this.send.emit({
      narrative: this.text,
      signature: this.signature,
      signedOn: this.signedOn,
      ...(decision ? { decision, comments: this.comments } : {}),
    });
  }
}
