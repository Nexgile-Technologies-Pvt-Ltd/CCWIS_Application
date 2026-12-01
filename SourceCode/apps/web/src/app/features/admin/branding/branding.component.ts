import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlertComponent, PageHeaderComponent } from '@ccwis/design/angular';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { type ApiProblem, toProblem } from '../../../core/api/api';
import { SessionService } from '../../../core/session/session.service';

/** The image types the header shows; the server checks the same list and the size. */
const TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'];
const MAX_BYTES = 64 * 1024;

/**
 * Increment 262: the tenant branding setting. The administrator uploads the agency's logo (shown at
 * the top left after sign-in, 48px high) with its alt text, or removes it so the header shows
 * the agency name. The logo is the agency's data, never part of the product code.
 */
@Component({
  selector: 'ccwis-branding',
  imports: [FormsModule, AlertComponent, PageHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ds-page-header
      title="Branding"
      subtitle="The agency logo shown at the top left after sign-in, in place of the CCWIS logo."
      [crumbs]="[{ label: 'Administration', link: '/app/admin' }, { label: 'Branding' }]"
    />
    <section class="ds-card ds-banded" aria-labelledby="br-h">
      <header><h2 id="br-h">Agency logo</h2></header>
      <form class="ds-card-body" (ngSubmit)="save()">
        @if (problem(); as p) {
          <ds-alert type="error" heading="The branding was not saved" [reference]="p.reference">{{
            p.message
          }}</ds-alert>
        }
        @if (saved()) {
          <ds-alert type="success" heading="Saved"
            >The header now shows {{ logo() ? 'the logo' : 'the agency name' }}.</ds-alert
          >
        }
        <div class="preview" aria-live="polite">
          <span class="label">Header preview</span>
          <span class="bar">
            @if (logo(); as l) {
              <img [src]="l" [alt]="alt() || agencyName()" height="48" />
            } @else {
              <span class="name">{{ agencyName() }}</span>
            }
          </span>
          @if (!logo()) {
            <p class="ds-muted">No logo: the header shows the CCWIS logo and the agency name.</p>
          }
        </div>
        <div class="ds-field">
          <label for="br-file">Logo image</label>
          <span class="ds-hint" id="br-file-hint"
            >PNG, JPEG, WebP or SVG, at most 64 KB. Shown 48px high. Crop empty margins around the artwork so
            it shows as large as possible.</span
          >
          <input
            id="br-file"
            type="file"
            [accept]="types"
            aria-describedby="br-file-hint"
            (change)="pick($event)"
          />
        </div>
        <div class="ds-field">
          <label for="br-alt">Alt text</label>
          <span class="ds-hint" id="br-alt-hint"
            >What a screen reader says for the logo, usually the agency's full name.</span
          >
          <input
            id="br-alt"
            name="alt"
            maxlength="120"
            aria-describedby="br-alt-hint"
            [ngModel]="alt()"
            (ngModelChange)="alt.set($event)"
          />
        </div>
        <div class="buttons">
          <button class="ds-btn primary" type="submit" [disabled]="busy() || !dirty()">Save</button>
          @if (logo()) {
            <button class="ds-btn danger" type="button" [disabled]="busy()" (click)="remove()">
              Remove logo
            </button>
          }
        </div>
      </form>
    </section>
  `,
  styles: `
    .preview {
      display: grid;
      gap: var(--space-2);
      margin-bottom: var(--space-4);
    }
    .label {
      font-weight: 700;
    }
    .bar {
      display: flex;
      align-items: center;
      min-height: 3.5rem;
      padding: var(--space-2) var(--space-4);
      background: var(--header);
      color: var(--header-text);
      border-radius: var(--radius-md);
      max-width: 24rem;
    }
    .bar img {
      height: 3rem;
      width: auto;
      max-width: 16rem;
      object-fit: contain;
    }
    .name {
      font-weight: 700;
      font-size: var(--text-lg);
    }
    .buttons {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
    }
    .ds-field {
      display: grid;
      gap: var(--space-1);
      margin-bottom: var(--space-4);
      max-width: 32rem;
    }
  `,
})
export class BrandingComponent {
  private readonly http = inject(HttpClient);
  private readonly session = inject(SessionService);
  protected readonly types = TYPES.join(',');
  protected readonly agencyName = computed(() => this.session.session()?.agencyName ?? '');
  private readonly current = computed(() => this.session.session()?.branding ?? { logo: null, logoAlt: '' });
  protected readonly logo = signal<string | null>(this.current().logo);
  protected readonly alt = signal<string>(this.current().logo ? this.current().logoAlt : '');
  protected readonly busy = signal(false);
  protected readonly saved = signal(false);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly dirty = computed(
    () =>
      this.logo() !== this.current().logo || (this.logo() !== null && this.alt() !== this.current().logoAlt),
  );

  protected pick(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    this.saved.set(false);
    if (!file) return;
    if (!TYPES.includes(file.type) || file.size > MAX_BYTES) {
      this.problem.set({
        status: 0,
        message: 'Choose a PNG, JPEG, WebP or SVG image of at most 64 KB.',
        details: [],
        reference: '',
      });
      return;
    }
    this.problem.set(null);
    const reader = new FileReader();
    reader.onload = () => this.logo.set(String(reader.result));
    reader.readAsDataURL(file);
  }

  protected remove(): void {
    this.logo.set(null);
    this.alt.set('');
    void this.save();
  }

  protected async save(): Promise<void> {
    this.busy.set(true);
    this.problem.set(null);
    this.saved.set(false);
    try {
      await firstValueFrom(
        this.http.put(`${environment.apiBase}/platform/branding`, {
          logo: this.logo(),
          logoAlt: this.logo() ? this.alt().trim() || null : null,
        }),
      );
      await this.session.load();
      this.saved.set(true);
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
