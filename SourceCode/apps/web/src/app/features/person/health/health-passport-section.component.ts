import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AlertComponent } from '@ccwis/design/angular';
import type { HealthPassportView } from '../../../core/api/health-passport-types';
import { LivingArrangementApi } from '../../../core/api/living-arrangement-api';
import { PROFILE_SECTION } from '../profile-context';
import { HealthOutOfHome } from './health-context';

const day = (v: string | null | undefined) => {
  if (!v) return '—';
  const [y, m, d] = v.slice(0, 10).split('-');
  return `${m}/${d}/${y}`;
};

/**
 * Video 10 validation (218; spec C-2.5 "Health passport (OOH only): caregiver received it, and the
 * date"): the child's health passport answers, read from the service cases of the child's removals
 * (increment 229 records them on the case's placement or living arrangement). Shown for a child
 * with out-of-home care the viewer may read; recording stays on the case.
 */
@Component({
  selector: 'ccwis-health-passport-section',
  imports: [AlertComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="ds-card ds-banded section" aria-labelledby="passport-h">
      <header>
        <h2 id="passport-h">Health Passport</h2>
      </header>
      <div class="ds-card-body ds-stack">
        @if (problem(); as e) {
          <ds-alert type="error" heading="The health passports did not load"
            ><p>{{ e }}</p></ds-alert
          >
        }
        @if (!cases().length) {
          <p class="ds-muted">
            The health passport applies to a child in out-of-home care; this person has no removal you can
            read.
          </p>
        } @else {
          <table class="ds-table">
            <caption>
              Health passports
            </caption>
            <thead>
              <tr>
                <th scope="col">CHILD'S PLACEMENT</th>
                <th scope="col">PROVIDED?</th>
                <th scope="col">DATE</th>
                <th scope="col">CASE</th>
              </tr>
            </thead>
            <tbody>
              @for (r of rows(); track r.id) {
                <tr>
                  <td>{{ placement(r) }}</td>
                  <td>{{ r.provided === 'yes' ? 'Yes' : 'No' }}</td>
                  <td>{{ day(r.providedOn) }}</td>
                  <td>{{ caseNumber(r) }}</td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="4">No health passport answer recorded yet.</td>
                </tr>
              }
            </tbody>
          </table>
          <p class="ds-hint">
            Record the health passport on the service case's placement or living arrangement.
          </p>
          <ul>
            @for (c of cases(); track c.caseId) {
              <li>
                <a [routerLink]="['/app/casework/cases', c.caseId]">Open service case {{ c.caseNumber }}</a>
              </li>
            }
          </ul>
        }
      </div>
    </section>
  `,
})
export class HealthPassportSectionComponent {
  private readonly ctx = inject(PROFILE_SECTION);
  private readonly ooh = inject(HealthOutOfHome);
  private readonly api = inject(LivingArrangementApi);
  protected readonly day = day;
  protected readonly problem = signal('');
  private readonly passports = signal<(HealthPassportView & { caseId: string })[]>([]);

  protected readonly cases = computed(() => {
    const seen = new Map<string, string>();
    for (const r of this.ooh.history()?.removals ?? []) seen.set(r.caseId, r.caseNumber);
    return [...seen.entries()].map(([caseId, caseNumber]) => ({ caseId, caseNumber }));
  });
  protected readonly rows = computed(() =>
    this.passports()
      .filter((r) => r.childPersonId === this.ctx.person().id)
      .sort((a, b) => b.providedOn.localeCompare(a.providedOn)),
  );

  constructor() {
    effect(() => void this.load(this.cases()));
  }

  private async load(cases: readonly { caseId: string }[]): Promise<void> {
    try {
      const all = await Promise.all(
        cases.map(async (c) =>
          (await this.api.healthPassports(c.caseId)).map((p) => ({ ...p, caseId: c.caseId })),
        ),
      );
      this.passports.set(all.flat());
    } catch (err) {
      this.problem.set(err instanceof Error ? err.message : 'Try again.');
    }
  }

  protected placement(r: HealthPassportView): string {
    const p = this.ooh.history()?.placements.find((x) => x.id === r.subjectId);
    if (p) return p.providerName ?? p.setting;
    return r.subjectType === 'casework.living-arrangement' ? 'Living arrangement' : 'Placement';
  }

  protected caseNumber(r: HealthPassportView & { caseId: string }): string {
    return this.cases().find((c) => c.caseId === r.caseId)?.caseNumber ?? '—';
  }
}
