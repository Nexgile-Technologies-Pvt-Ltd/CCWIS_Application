import { ChangeDetectionStrategy, Component, computed, ElementRef, inject, input } from '@angular/core';
import { type FormDefinition, type FormResponse, ratingSummary } from '@ccwis/engine-forms';
import { printAssessment } from './assessment-print';

/** Labels a code (table, key); the key itself when the host has no label. */
export type CodeLabel = (table: string, key: string) => string;

/**
 * Increment 212 (212b.md, step 8): the CANS Summary Sheet — a read-only view computed from an
 * approved CANS by the form's `ratingSummary`: the QI box (Service Intensity Need Level and QRTP
 * Recommendation, worked out by the agency rule or entered by the Qualified Individual), useful
 * strengths, strengths to build, trauma experiences rated 1 and the actionable needs (caregiver
 * rows labelled "- PP1" or "- CCG"). "PRINT CANS SUMMARY SHEET" prints only the sheet.
 *
 * Host hook (increment 206 owns the assessment components):
 * `<ccwis-cans-summary-sheet [definition]="form" [answers]="item.answers" [label]="codeLabel" />`
 * under an approved instance whose form has a rating summary.
 */
@Component({
  selector: 'ccwis-cans-summary-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (summary(); as s) {
      <section class="sheet" [attr.aria-labelledby]="id + '-title'">
        <div class="head">
          <h3 class="h3" [id]="id + '-title'">{{ title() }}</h3>
          <button type="button" class="ds-btn" (click)="print()">Print CANS summary sheet</button>
        </div>
        @if (s.rule; as rule) {
          <div class="qi" role="group" [attr.aria-label]="rule.label">
            <h4 class="h4">{{ rule.label }}</h4>
            <dl>
              @for (v of rule.values; track v.key) {
                <div>
                  <dt>{{ v.label }}</dt>
                  <dd>
                    {{ v.value ? label()(v.codeTable, v.value) : 'Not worked out' }}
                    @if (v.value) {
                      <span class="hint">({{ v.manual ? 'entered by the QI' : 'agency rule' }})</span>
                    }
                  </dd>
                </div>
              }
            </dl>
          </div>
        }
        @for (g of groups(); track g.name) {
          <h4 class="h4">{{ g.name }}</h4>
          <dl class="rows">
            @for (l of g.lines; track l.key) {
              <div>
                <dt>{{ l.label }}</dt>
                <dd>
                  @if (l.items.length) {
                    <ul>
                      @for (item of l.items; track $index) {
                        <li>{{ item }}</li>
                      }
                    </ul>
                  } @else {
                    None
                  }
                </dd>
              </div>
            }
          </dl>
        }
      </section>
    }
  `,
  styles: `
    .sheet {
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 0.75rem 1rem 1rem;
      margin: 1rem 0;
    }
    .head {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem 1rem;
      align-items: center;
      justify-content: space-between;
    }
    .qi {
      border: 2px solid var(--border);
      border-radius: var(--radius);
      padding: 0.5rem 1rem;
      margin: 0.75rem 0;
    }
    dl > div {
      display: grid;
      grid-template-columns: minmax(10rem, 18rem) 1fr;
      gap: 0.25rem 1rem;
      padding: 0.375rem 0;
      border-bottom: 1px solid var(--border);
    }
    dt {
      font-weight: 600;
    }
    dd {
      margin: 0;
    }
    ul {
      margin: 0;
      padding-inline-start: 1.25rem;
    }
    .hint {
      color: var(--muted);
    }
    @media (max-width: 40rem) {
      dl > div {
        grid-template-columns: 1fr;
      }
    }
  `,
})
export class CansSummarySheetComponent {
  /** The served form definition (its rule table attached by the server). */
  readonly definition = input.required<FormDefinition>();
  readonly answers = input.required<FormResponse>();
  readonly label = input<CodeLabel>((_table, key) => key);
  readonly title = input('CANS Summary Sheet');

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly id = `cans${Math.random().toString(36).slice(2, 8)}`;
  protected readonly summary = computed(() => ratingSummary(this.definition(), this.answers()));
  /** The rows under their headings, in order. */
  protected readonly groups = computed(() => {
    const out: { name: string; lines: { key: string; label: string; items: readonly string[] }[] }[] = [];
    for (const line of this.summary()?.lines ?? []) {
      const last = out.at(-1);
      if (last && last.name === line.group) last.lines.push(line);
      else out.push({ name: line.group, lines: [line] });
    }
    return out;
  });

  protected print(): void {
    const sheet = this.host.nativeElement.querySelector<HTMLElement>('.sheet');
    if (sheet) printAssessment(sheet, this.title());
  }
}
