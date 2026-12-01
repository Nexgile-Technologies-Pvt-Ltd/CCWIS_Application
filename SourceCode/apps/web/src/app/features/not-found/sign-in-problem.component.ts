import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { AlertComponent, EmptyStateComponent } from '@ccwis/design/angular';
import { AuthSession } from '../../core/auth/auth';

/** More than this between the computer's clock and the server's, and sign-in tokens are rejected. */
const SKEW_LIMIT_MS = 2 * 60 * 1000;

/**
 * UI refresh 2026-11: where the sign-in library sends the browser when a sign-in does not complete
 * (`unauthorizedRoute`). Before, that route did not exist and showed "Page not found". The most
 * common cause in practice is the computer's clock being wrong: the token then looks expired or
 * not yet valid. The page compares the clock with the server's `Date` header and says by how much
 * it is off, then offers a fresh sign-in.
 */
@Component({
  selector: 'ccwis-sign-in-problem',
  imports: [EmptyStateComponent, AlertComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    /* Phase 2: a centred status panel - the heading, any clock warning and the card share one
       readable column. */
    :host {
      display: block;
      max-width: 44rem;
      margin: var(--space-6) auto 0;
    }
    h1 {
      margin: 0 0 var(--space-4);
      text-align: center;
    }
    ds-alert {
      display: block;
      margin-bottom: var(--space-4);
    }
    .ds-card {
      border-top: 4px solid var(--primary);
      padding: var(--space-6) var(--space-6) var(--space-5);
    }
    .ds-card p {
      max-width: 36rem;
      margin-inline: auto;
      color: var(--muted);
    }
    .ds-card .ds-btn {
      min-height: 2.75rem;
      margin-top: var(--space-2);
    }
    @media (max-width: 40rem) {
      :host {
        margin-top: var(--space-2);
      }
      h1 {
        text-align: left;
      }
      .ds-card {
        padding: var(--space-4) var(--space-3);
      }
    }
  `,
  template: `
    <h1>Sign-in didn't complete</h1>
    @if (skew(); as s) {
      <ds-alert type="warning" heading="Your computer's clock is {{ s }}">
        <p>
          Sign-in checks the time on your computer. Turn on <strong>Set time automatically</strong> in your
          computer's date and time settings (and check the time zone), then sign in again.
        </p>
      </ds-alert>
    }
    <div class="ds-card">
      <ds-empty-state
        title="We couldn't confirm your sign-in, so you haven't been signed in."
        art="no-results"
      >
        <p>
          This can happen when the sign-in page was left open too long, was opened from a bookmark, or when
          the computer's clock is wrong. Signing in again usually fixes it.
        </p>
        <button type="button" class="ds-btn primary" (click)="auth.signIn()">Sign in again</button>
      </ds-empty-state>
    </div>
  `,
})
export class SignInProblemComponent {
  protected readonly auth = inject(AuthSession);
  /** "15 hours ahead", or null when the clock is close enough (or the server time is unknown). */
  protected readonly skew = signal<string | null>(null);

  constructor() {
    void this.checkClock();
  }

  private async checkClock(): Promise<void> {
    try {
      const sent = Date.now();
      const res = await fetch('config.json', { method: 'HEAD', cache: 'no-store' });
      const server = Date.parse(res.headers.get('date') ?? '');
      if (Number.isNaN(server)) return;
      const diff = (sent + Date.now()) / 2 - server;
      if (Math.abs(diff) < SKEW_LIMIT_MS) return;
      const hours = Math.abs(diff) / 3_600_000;
      const amount =
        hours >= 1
          ? `${Math.round(hours)} hour${Math.round(hours) === 1 ? '' : 's'}`
          : `${Math.round(Math.abs(diff) / 60_000)} minutes`;
      this.skew.set(`${amount} ${diff > 0 ? 'ahead' : 'behind'}`);
    } catch {
      // Unknown server time: the general advice below still applies.
    }
  }
}
