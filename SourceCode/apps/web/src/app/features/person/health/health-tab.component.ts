import { ChangeDetectionStrategy, Component, computed, inject, type OnInit, signal } from '@angular/core';
import { healthRecordIn } from '@ccwis/contracts';
import { AlertComponent, SectionMenuComponent } from '@ccwis/design/angular';
import type { SectionMenuGroup } from '@ccwis/design/menu';
import { toProblem } from '../../../core/api/api';
import { CodeLabels } from '../../../shared/labels';
import { PROFILE_SECTION } from '../profile-context';
import { HealthOutOfHome } from './health-context';
import { HEALTH_CODE_TABLES, HEALTH_MENU } from './health-defs';
import { HealthPassportSectionComponent } from './health-passport-section.component';
import { HealthSubsectionComponent } from './health-subsection.component';
import { HealthSummaryComponent } from './health-summary.component';
import { HospitalizationSectionComponent } from './hospitalization-section.component';
import { HOSPITALIZATION_TABLES, hospitalizationCount } from './hospitalization-rows';

/**
 * Video 10 validation (increments 216–218; spec C-2.5, part B §B9): Person profile › Health. A
 * vertical sub-menu with an icon per sub-section, in the reference's order (Person Health Summary,
 * Examination, … Hospitalization (230) …, Health Passport (229)), and the chosen sub-section beside
 * it. The registry entry is unchanged (`health`), so the out-of-home checklist links
 * (`person/health`) open the summary.
 */
@Component({
  selector: 'ccwis-health-tab',
  imports: [
    AlertComponent,
    SectionMenuComponent,
    HealthSubsectionComponent,
    HealthSummaryComponent,
    HealthPassportSectionComponent,
    HospitalizationSectionComponent,
  ],
  providers: [HealthOutOfHome],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (problem(); as e) {
      <ds-alert type="error" heading="The health code lists did not load"
        ><p>{{ e }}</p></ds-alert
      >
    }
    <div class="health">
      <div class="menu">
        <ds-section-menu
          orientation="horizontal"
          more
          label="Health sub-sections"
          idPrefix="htab-"
          panel="health-sub-panel"
          [groups]="menu()"
          [current]="current()"
          (selected)="current.set($event)"
        />
      </div>
      <div class="panel" id="health-sub-panel" role="tabpanel" [attr.aria-labelledby]="'htab-' + current()">
        @switch (current()) {
          @case ('summary') {
            <ccwis-health-summary (opened)="current.set($event)" />
          }
          @case ('hospitalization') {
            <ccwis-hospitalization-section />
          }
          @case ('passport') {
            <ccwis-health-passport-section />
          }
          @default {
            @if (item()?.def; as d) {
              <ccwis-health-subsection [def]="d" />
            }
          }
        }
      </div>
    </div>
  `,
  styles: `
    .health {
      display: grid;
      /* PO 2026-11-11: the sub-sections are tabs above the content (second-level menu). */
      grid-template-columns: minmax(0, 1fr);
      gap: 1rem;
      align-items: start;
    }
    @media (max-width: 48rem) {
      .health {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
})
export class HealthTabComponent implements OnInit {
  protected readonly ctx = inject(PROFILE_SECTION);
  private readonly codes = inject(CodeLabels);
  private readonly ooh = inject(HealthOutOfHome);
  protected readonly problem = signal('');
  protected readonly current = signal('summary');
  protected readonly item = computed(() => HEALTH_MENU.find((m) => m.id === this.current()) ?? null);

  /** The sub-menu with a count on each sub-section the server returned. */
  protected readonly menu = computed((): SectionMenuGroup[] => {
    const health = this.ctx.person().sections['health'];
    const readable = health && !health.restricted;
    return [
      {
        items: HEALTH_MENU.map((m) => {
          const count = !readable
            ? undefined
            : m.def
              ? health.items.filter((i) => healthRecordIn(m.def!, i)).length
              : m.id === 'hospitalization'
                ? (hospitalizationCount(this.ctx.person()) ?? undefined)
                : undefined;
          return {
            id: m.id,
            label: m.label,
            icon: m.icon,
            ...(count ? { marks: { count, countOf: ['record', 'records'] as [string, string] } } : {}),
          };
        }),
      },
    ];
  });

  async ngOnInit(): Promise<void> {
    void this.ooh.load(this.ctx.person().id);
    try {
      await this.codes.load(...HEALTH_CODE_TABLES, ...HOSPITALIZATION_TABLES);
    } catch (err) {
      this.problem.set(toProblem(err).message);
    }
  }
}
