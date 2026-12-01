import { ChangeDetectionStrategy, Component, computed, inject, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { healthRecordIn, HEALTH_SUBSECTIONS } from '@ccwis/contracts';
import { IconComponent } from '@ccwis/design/angular';
import { CodeLabels } from '../../../shared/labels';
import { PROFILE_SECTION } from '../profile-context';
import { ProfileSectionComponent } from '../profile-section.component';
import { ALL_PROFILE_SECTIONS, type SectionDef } from '../profile-sections';
import { cell, HEALTH_MENU, healthRows, inRange, matches } from './health-defs';
import { hospitalizationRows } from './hospitalization-rows';

interface SummaryGroup {
  readonly id: string;
  readonly label: string;
  readonly headers: readonly string[];
  readonly rows: readonly { id: string; cells: readonly string[] }[];
}

const day = (v: string | null) => {
  if (!v) return '—';
  const [y, m, d] = v.split('-');
  return `${m}/${d}/${y}`;
};

/**
 * Video 10 validation (216; spec C-2.5 "Person health summary", B9 "date range, SEARCH, PRINT,
 * Expand"): every Health sub-section's records in one place, rolled up by sub-section, with a date
 * range, a search, Print and Expand all. Below it, all health records as the profile has always
 * listed them (with "Add health record" for a record of any type).
 */
@Component({
  selector: 'ccwis-health-summary',
  imports: [FormsModule, IconComponent, ProfileSectionComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let p = ctx.person();
    @let health = p.sections['health'];
    <section class="ds-card ds-banded section" aria-labelledby="health-summary-h">
      <header>
        <h2 id="health-summary-h">Person Health Summary</h2>
      </header>
      <div class="ds-card-body ds-stack">
        @if (!health || health.restricted) {
          <p class="ds-muted">You do not have access to health records.</p>
        } @else {
          <form class="filters" role="search" aria-label="Health summary" (ngSubmit)="search()">
            <div class="ds-field">
              <label for="hs-from">Show records from</label>
              <input id="hs-from" name="from" type="date" [(ngModel)]="from" />
            </div>
            <div class="ds-field">
              <label for="hs-to">Show records to</label>
              <input id="hs-to" name="to" type="date" [(ngModel)]="to" />
            </div>
            <div class="ds-field">
              <label for="hs-q">Search health records</label>
              <input id="hs-q" name="q" type="search" [(ngModel)]="q" />
            </div>
            <button type="submit" class="ds-btn primary"><ds-icon name="search" [size]="18" /> Search</button>
            <button type="button" class="ds-btn" (click)="print()">
              <ds-icon name="print" [size]="18" /> Print the summary
            </button>
            <button
              type="button"
              class="ds-btn"
              [attr.aria-pressed]="expanded()"
              (click)="expanded.set(!expanded())"
            >
              <ds-icon [name]="expanded() ? 'unfold_less' : 'unfold_more'" [size]="18" />
              {{ expanded() ? 'Collapse all' : 'Expand all' }}
            </button>
          </form>
          <p class="ds-hint" aria-live="polite">
            {{ total() }} health {{ total() === 1 ? 'record' : 'records' }} shown.
          </p>
          @for (g of groups(); track g.id) {
            <details [open]="expanded()">
              <summary>
                <strong>{{ g.label }}</strong> ({{ g.rows.length }})
              </summary>
              @if (g.rows.length) {
                <div class="scroll" tabindex="0" [attr.aria-label]="g.label + ' records'">
                  <table class="ds-table">
                    <caption class="sr-only">
                      {{
                        g.label
                      }}
                    </caption>
                    <thead>
                      <tr>
                        @for (h of g.headers; track $index) {
                          <th scope="col">{{ h }}</th>
                        }
                      </tr>
                    </thead>
                    <tbody>
                      @for (r of g.rows; track r.id) {
                        <tr>
                          @for (c of r.cells; track $index) {
                            <td>{{ c }}</td>
                          }
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              } @else {
                <p class="ds-muted">None in this range.</p>
              }
              <button type="button" class="ds-btn small" (click)="opened.emit(g.id)">
                Open {{ g.label }}
              </button>
            </details>
          }
        }
      </div>
    </section>
    <ccwis-profile-section
      [personId]="p.id"
      [def]="all"
      [section]="health ?? empty"
      [canEdit]="ctx.canEdit() && p.canSeeSensitive"
      (changed)="ctx.changed($event)"
    />
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }
    .filters {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem 1rem;
      align-items: end;
    }
    details {
      border-top: 1px solid var(--border, currentColor);
      padding: 0.5rem 0;
    }
    summary {
      cursor: pointer;
    }
    .scroll {
      overflow-x: auto;
      margin: 0.5rem 0;
    }
    @media print {
      .filters,
      button {
        display: none;
      }
    }
  `,
})
export class HealthSummaryComponent {
  protected readonly ctx = inject(PROFILE_SECTION);
  private readonly codes = inject(CodeLabels);
  readonly opened = output<string>();
  protected readonly empty = { restricted: false, items: [] };
  /** The profile's health list under its own heading (the band above is the summary). */
  protected readonly all: SectionDef = {
    ...(ALL_PROFILE_SECTIONS.find((s) => s.key === 'health') as SectionDef),
    title: 'All health records',
  };
  protected readonly expanded = signal(false);
  private readonly applied = signal({ from: '', to: '', q: '' });
  protected from = '';
  protected to = '';
  protected q = '';

  protected search(): void {
    this.applied.set({ from: this.from, to: this.to, q: this.q });
    this.expanded.set(true);
  }

  protected print(): void {
    this.expanded.set(true);
    setTimeout(() => window.print());
  }

  protected readonly groups = computed((): SummaryGroup[] => {
    const p = this.ctx.person();
    const section = p.sections['health'];
    const { from, to, q } = this.applied();
    const label = (t: string, k: string) => this.codes.label(t, k);
    const keep = (r: { fromOn: string | null; toOn: string | null }, cells: string[]) =>
      inRange(r, from, to) && matches(cells, q);
    const out: SummaryGroup[] = [];
    for (const m of HEALTH_MENU) {
      if (m.def) {
        const d = m.def;
        const rows = healthRows(d, section)
          .map((r) => ({ r, cells: d.columns.map((c) => cell(d, r, c.field, label, p.birthDate)) }))
          .filter((x) => keep(x.r, x.cells))
          .map((x) => ({ id: x.r.id, cells: x.cells }));
        out.push({ id: m.id, label: m.label, headers: d.columns.map((c) => c.header), rows });
      } else if (m.id === 'hospitalization') {
        const rows = hospitalizationRows(section)
          .map((h) => ({
            h,
            cells: [
              day(h.erVisitOn),
              day(h.admittedOn),
              h.hospitalName || '—',
              h.dischargedOn ? day(h.dischargedOn) : 'Not discharged',
            ],
          }))
          .filter((x) => keep({ fromOn: x.h.erVisitOn ?? x.h.admittedOn, toOn: x.h.dischargedOn }, x.cells))
          .map((x) => ({ id: x.h.id, cells: x.cells }));
        out.push({
          id: m.id,
          label: m.label,
          headers: ['ER VISIT DATE', 'ADMISSION DATE', 'HOSPITAL NAME', 'DISCHARGE DATE'],
          rows,
        });
      }
    }
    // Records of a type no sub-section lists (an allergy, say) still roll up.
    const other = (section?.items ?? []).filter(
      (i) => i['type'] !== 'hospitalization' && !HEALTH_SUBSECTIONS.some((d) => healthRecordIn(d, i)),
    );
    const rows = other
      .map((i) => {
        const r = {
          fromOn: (i['fromOn'] as string | null) ?? null,
          toOn: (i['toOn'] as string | null) ?? null,
        };
        return {
          i,
          r,
          cells: [
            label('health-record-type', String(i['type'])),
            String(i['description'] ?? ''),
            day(r.fromOn),
            day(r.toOn),
          ],
        };
      })
      .filter((x) => keep(x.r, x.cells))
      .map((x) => ({ id: x.i.id, cells: x.cells }));
    if (other.length)
      out.push({
        id: 'summary',
        label: 'Other health records',
        headers: ['TYPE', 'DESCRIPTION', 'FROM', 'TO'],
        rows,
      });
    return out;
  });

  protected readonly total = computed(() => this.groups().reduce((n, g) => n + g.rows.length, 0));
}
