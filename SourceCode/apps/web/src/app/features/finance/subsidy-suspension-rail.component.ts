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
import type { SubsidyProgram } from '../../core/api/subsidy-rate-api';
import { SubsidySuspensionApi, type SubsidySuspensionRail } from '../../core/api/subsidy-suspension-api';

/**
 * Increment 278: the rail widget of the suspensions, from real data only: payments paused now (since
 * when, until when, how many days), or from a later approved day (the system suspension at removal +
 * 30 days), and the suspension or change waiting for approval. Hidden when there is none of these.
 * Reloads when `stamp` changes (the host reloaded its record).
 */
@Component({
  selector: 'ccwis-subsidy-suspension-rail',
  imports: [RouterLink, SectionCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (shown(); as r) {
      <ds-section-card heading="Suspension" dense>
        <dl class="ds-dl">
          @if (r.active; as a) {
            <dt>Payments paused</dt>
            <dd>
              Since {{ date(a.fromOn) }}{{ a.toOn ? ', to ' + date(a.toOn) : '' }}
              <span class="ds-pill tone-warning">{{ a.days }} {{ a.days === 1 ? 'day' : 'days' }}</span>
            </dd>
          }
          @if (r.upcoming; as u) {
            <dt>Payments pause</dt>
            <dd>From {{ date(u.fromOn) }}</dd>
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
export class SubsidySuspensionRailComponent {
  private readonly api = inject(SubsidySuspensionApi);
  readonly caseId = input.required<string>();
  readonly childPersonId = input.required<string>();
  readonly program = input.required<SubsidyProgram>();
  /** Any value that changes when the host reloads (the rail fetches again). */
  readonly stamp = input<unknown>(null);
  /** Where the pending suspension opens (the suspension step). */
  readonly link = input<readonly string[] | null>(null);

  private readonly rail = signal<SubsidySuspensionRail | null>(null);
  protected readonly date = shortDate;
  protected readonly when = shortDateTime;
  protected readonly shown = computed(() => {
    const r = this.rail();
    return r && (r.active || r.upcoming || r.pending) ? r : null;
  });
  protected readonly pendingText = computed(() => {
    const p = this.rail()?.pending;
    if (!p) return '';
    const dates = `${shortDate(p.fromOn)}${p.toOn ? ` to ${shortDate(p.toOn)}` : ''}`;
    return `${p.change ? 'Change' : 'Suspension'} ${dates} · Review`;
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
      // The rail is a convenience: the step shows the problem.
      this.rail.set(null);
    }
  }
}
