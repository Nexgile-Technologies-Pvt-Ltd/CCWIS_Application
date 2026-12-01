import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { SectionCardComponent, shortDate, shortDateTime } from '@ccwis/design/angular';
import { SubsidyChangeApi, type SubsidyChangeRail } from '../../core/api/subsidy-change-api';
import type { SubsidyProgram } from '../../core/api/subsidy-rate-api';

/**
 * Increment 279: the rail widget of the agreement changes, from real data only: the extended end (and
 * the end it replaced), the last approved switch, and the change waiting for approval. Hidden when
 * there is none of these. Reloads when `stamp` changes (the host reloaded its record).
 */
@Component({
  selector: 'ccwis-subsidy-change-rail',
  imports: [RouterLink, SectionCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (shown(); as r) {
      <ds-section-card heading="Agreement changes" dense>
        <dl class="ds-dl">
          @if (r.extendedTo) {
            <dt>Extended to</dt>
            <dd>
              {{ date(r.extendedTo) }}
              @if (r.originalEndOn) {
                <span class="ds-muted">Was {{ date(r.originalEndOn) }}</span>
              }
            </dd>
          }
          @if (r.lastSwitchOn) {
            <dt>Primary switched</dt>
            <dd>{{ date(r.lastSwitchOn) }}</dd>
          }
          @if (r.pending; as p) {
            <dt>Waiting for approval</dt>
            <dd>
              @if (link(); as l) {
                <a [routerLink]="l">{{ pendingText() }}</a>
              } @else {
                {{ pendingText() }}
              }
              @if (p.submittedAt) {
                <span class="ds-muted">Sent {{ when(p.submittedAt) }}</span>
              }
            </dd>
          }
        </dl>
      </ds-section-card>
    }
  `,
  styles: `
    :host {
      display: contents;
    }
    dd .ds-muted {
      display: block;
    }
  `,
})
export class SubsidyChangeRailComponent {
  private readonly api = inject(SubsidyChangeApi);
  readonly caseId = input.required<string>();
  readonly childPersonId = input.required<string>();
  readonly program = input.required<SubsidyProgram>();
  /** Any value that changes when the host reloads (the rail fetches again). */
  readonly stamp = input<unknown>(null);
  /** Where the pending change opens (the agreement step or tab). */
  readonly link = input<readonly string[] | null>(null);

  private readonly rail = signal<SubsidyChangeRail | null>(null);
  protected readonly date = shortDate;
  protected readonly when = shortDateTime;
  protected readonly shown = computed(() => {
    const r = this.rail();
    return r && (r.extendedTo || r.lastSwitchOn || r.pending) ? r : null;
  });
  protected readonly pendingText = computed(() => {
    const p = this.rail()?.pending;
    if (!p) return '';
    return p.kind === 'extension'
      ? `Extension to ${p.extendTo ? shortDate(p.extendTo) : ''} · Review`
      : `Switch from ${shortDate(p.effectiveOn)} · Review`;
  });

  constructor() {
    effect(() => {
      const args = [this.caseId(), this.childPersonId(), this.program()] as const;
      this.stamp();
      untracked(() => void this.load(...args));
    });
  }

  private async load(caseId: string, child: string, program: SubsidyProgram): Promise<void> {
    try {
      this.rail.set((await this.api.forCase(caseId, child, program)).rail);
    } catch {
      // The rail is a convenience: the screen shows the problem.
      this.rail.set(null);
    }
  }
}
