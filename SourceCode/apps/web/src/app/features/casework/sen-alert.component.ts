import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { AlertComponent } from '@ccwis/design/angular';

/** Per-viewer convenience only (the browser's storage); a blocked store shows the alert again. */
function readDismissed(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

/**
 * Increment 173 (CJAMS regression suite "Risk of Harm" TC_001 r31): opening a case with an Active
 * substance-exposed newborn shows "<child> is added as a Active Substance New Born Client in this
 * Case" with "Do Not Notify Me Again" and OK. OK hides it until the page is opened again; "Do Not
 * Notify Me Again" hides it for this case in this browser.
 */
@Component({
  selector: 'ccwis-sen-alert',
  imports: [AlertComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (m of shown(); track m.personId) {
      <ds-alert type="info" heading="Substance exposed newborn">
        <p>{{ m.name }} is added as an Active Substance Exposed Newborn client in this case.</p>
        <div class="actions">
          <button type="button" class="ds-btn small" (click)="never(m.personId)">
            Do not notify me again
          </button>
          <button type="button" class="ds-btn small primary" (click)="ok(m.personId)">OK</button>
        </div>
      </ds-alert>
    }
  `,
  styles: `
    .actions {
      display: flex;
      gap: 0.5rem;
      flex-wrap: wrap;
    }
  `,
})
export class SenAlertComponent {
  readonly caseId = input.required<string>();
  readonly members = input<readonly { personId: string; name: string }[]>([]);
  private readonly hidden = signal<ReadonlySet<string>>(new Set());

  protected readonly shown = computed(() =>
    this.members().filter((m) => !this.hidden().has(m.personId) && !readDismissed(this.key(m.personId))),
  );

  private key(personId: string): string {
    return `ccwis.sen-alert.${this.caseId()}.${personId}`;
  }

  protected ok(personId: string): void {
    this.hidden.update((s) => new Set([...s, personId]));
  }

  protected never(personId: string): void {
    try {
      localStorage.setItem(this.key(personId), '1');
    } catch {
      // Storage blocked: the alert is hidden for this visit only.
    }
    this.ok(personId);
  }
}
