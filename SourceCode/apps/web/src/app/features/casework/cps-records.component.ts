import { ChangeDetectionStrategy, Component, inject, input, type OnInit } from '@angular/core';
import { shortDate } from '@ccwis/design/angular';
import type { ServiceCaseView } from '../../core/api/ccwis-api';
import { DocumentsPanelComponent } from '../../shared/documents-panel.component';
import { CodeLabels } from '../../shared/labels';

type CpsRecords = NonNullable<ServiceCaseView['cpsRecords']>;
type Sdm = NonNullable<ServiceCaseView['sdmScreenings']>;

/** The tables an assessment result may come from (safety, SAFE-C, risk). */
const RESULT_TABLES = ['safety-decision', 'safe-c-decision', 'risk-level'] as const;
const STATUS: Record<string, string> = {
  draft: 'Draft',
  submitted: 'Waiting for the supervisor',
  approved: 'Approved',
  returned: 'Returned for changes',
};

/**
 * Increment 178 (Case Connect, FD 16 ¶6-15): the connected CPS cases' contacts and assessments,
 * read through on the service case. Increment 184 (CC-10): with labels, not code keys.
 */
@Component({
  selector: 'ccwis-cps-records',
  imports: [DocumentsPanelComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let cps = records();
    @if (cps.contacts.length || cps.assessments.length || sdm().length) {
      <section class="ds-card" aria-labelledby="cps-h">
        <header><h2 id="cps-h">From the connected CPS cases</h2></header>
        <div class="ds-card-body">
          <ul>
            @for (x of cps.contacts; track x.id) {
              <li>
                {{ x.caseNumber }} · Contact: {{ codes.label('contact-type', x.type) }} ·
                {{ date(x.occurredAt) }}
              </li>
            }
            @for (x of cps.assessments; track x.id) {
              <li>
                {{ x.caseNumber }} · Assessment: {{ codes.label('assessment-type', x.type)
                }}{{ x.result ? ' · ' + result(x.result) : '' }} · {{ status(x.status) }}
              </li>
            }
          </ul>
          <!-- Increment 189 (CC-10, FD 16 ¶12): the SDM screening of each report. -->
          @for (x of sdm(); track x.reportId) {
            <h3 class="h4">SDM screening · report {{ x.reportNumber }}</h3>
            <p>
              {{ x.recorded ? 'Screening tool completed' : 'No screening tool' }}
              @if (x.recommendedDecision) {
                · Recommended: {{ codes.label('screening-recommendation', x.recommendedDecision) }}
              }
              @if (x.decision) {
                · Decision: {{ codes.label('screening-recommendation', x.decision) }}
              }
              @if (x.responseHours !== null) {
                · Response within {{ x.responseHours }} hours
              }
            </p>
            @if (x.items.length) {
              <ul>
                @for (i of x.items; track $index) {
                  <li>
                    {{ codes.label('maltreatment-type', i.type)
                    }}{{ i.subtype ? ': ' + item(i.subtype) : '' }}
                  </li>
                }
              </ul>
            }
          }
        </div>
      </section>
      <!-- Increment 189 (CC-10, FD 16 ¶14): intake-level documents, under the report's read rule. -->
      @for (x of sdm(); track x.reportId) {
        <ccwis-documents-panel
          subjectType="intake.report"
          [subjectId]="x.reportId"
          [canUpload]="false"
          [heading]="'Intake documents · report ' + x.reportNumber"
        />
      }
    }
  `,
})
export class CpsRecordsComponent implements OnInit {
  protected readonly codes = inject(CodeLabels);
  readonly records = input.required<CpsRecords>();
  readonly sdm = input<Sdm>([]);
  protected readonly date = shortDate;

  async ngOnInit(): Promise<void> {
    await this.codes
      .load(
        'contact-type',
        'assessment-type',
        'screening-recommendation',
        'maltreatment-type',
        ...RESULT_TABLES,
      )
      .catch(() => undefined);
  }

  protected result(key: string): string {
    for (const t of RESULT_TABLES) {
      const label = this.codes.label(t, key);
      if (label !== key) return label;
    }
    return key;
  }

  /** The SDM item key (e.g. gn-supervision) as words; its label lives in the SDM tool, not a code table. */
  protected item(key: string): string {
    const words = key.replace(/-/g, ' ');
    return words.charAt(0).toUpperCase() + words.slice(1);
  }

  protected status(key: string): string {
    return STATUS[key] ?? key;
  }
}
