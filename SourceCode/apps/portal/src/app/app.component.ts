import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';

@Component({
  selector: 'ccwis-root',
  imports: [RouterOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a class="skip" href="#main">Skip to main content</a>
    <header class="site"><span class="title">Child welfare portal</span></header>
    <main id="main" tabindex="-1"><router-outlet /></main>
  `,
  styles: `
    .skip {
      position: absolute;
      left: -9999px;
      top: 0;
      background: var(--primary-darker);
      color: var(--bg);
      padding: 0.5rem 1rem;
    }
    .skip:focus {
      left: 0;
    }
    .site {
      padding: 0.75rem 1rem;
      background: var(--header);
      color: var(--header-text);
      border-bottom: 1px solid var(--border);
    }
    .title {
      font-size: 1.25rem;
      font-weight: 700;
    }
    main {
      max-width: 60rem;
      margin: 0 auto;
      padding: 1rem;
    }
  `,
})
export class AppComponent {}
