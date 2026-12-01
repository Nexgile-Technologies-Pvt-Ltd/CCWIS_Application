import { ChangeDetectionStrategy, Component, inject, input, type OnInit } from '@angular/core';
import { IconComponent, shortDate } from '@ccwis/design/angular';
import type { AssistanceView, ExtendedDetail } from '../../core/api/assistance-types';
import { CodeLabels } from '../../shared/labels';

const YES_NO: Record<string, string> = { yes: 'Yes', no: 'No' };

/**
 * Increment 183 (re-walk IVE-AA-4, AA-13, AA-24, AA-25, AA-31, AA-32, GAP-3): the read-only blocks of
 * a IV-E adoption or guardianship assistance determination — identifying / client information
 * (FD 12 img6, FD 13 img5, FD 12 img4), Section B 4 AFDC eligible inherited from the birth child's
 * IV-E foster care episode (FD 12 img1), Section C (FD 12 img10) and the 18–21 detail lists
 * (FD 12 img15).
 */
@Component({
  selector: 'ccwis-assistance-details',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './ive-page.component.css',
  template: `
    @let d = view();
    @let i = d.identity;
    <section class="ds-card ds-banded block" aria-labelledby="id-h">
      <header>
        <h2 id="id-h">
          {{
            d.program === 'adoption' && d.kind !== 'redetermination'
              ? 'Identifying information'
              : 'Client information'
          }}
        </h2>
      </header>
      <div class="ds-card-body">
        <div class="ds-detail-groups">
          <section class="ds-detail-group">
            <h3><ds-icon name="folder" [size]="20" />Request</h3>
            <dl class="ds-dl facts">
              <div>
                <dt>Created date</dt>
                <dd>{{ date(i.createdOn.slice(0, 10)) }}</dd>
              </div>
              <div>
                <dt>Agency</dt>
                <dd>{{ i.agency }}</dd>
              </div>
              <div>
                <dt>County of jurisdiction</dt>
                <dd>{{ i.jurisdiction ?? i.county ?? 'Not recorded' }}</dd>
              </div>
              <div>
                <dt>Case number</dt>
                <dd>{{ i.caseNumber }}</dd>
              </div>
            </dl>
          </section>
          <section class="ds-detail-group">
            <h3><ds-icon name="person" [size]="20" />Child</h3>
            <dl class="ds-dl facts">
              <div>
                <dt>Name of child</dt>
                <dd>{{ d.child?.name }}</dd>
              </div>
              <div>
                <dt>Client ID</dt>
                <dd>{{ d.child?.personNumber }}</dd>
              </div>
              <div>
                <dt>Date of birth</dt>
                <dd>{{ i.birthDate ? date(i.birthDate) : 'Not recorded' }}</dd>
              </div>
              <div>
                <dt>Gender</dt>
                <dd>{{ i.gender ? codes.label('sex', i.gender) : 'Not recorded' }}</dd>
              </div>
            </dl>
          </section>
          <section class="ds-detail-group">
            <h3><ds-icon name="people" [size]="20" />Adoption or guardianship</h3>
            <dl class="ds-dl facts">
              @if (d.program === 'adoption') {
                @for (p of parents(); track $index) {
                  <div>
                    <dt>Name of adoptive parent {{ $index + 1 }}</dt>
                    <dd>{{ p ? p.name + ' (' + p.personNumber + ')' : 'Not recorded' }}</dd>
                  </div>
                }
                <div>
                  <dt>Provider ID of adoptive parent</dt>
                  <dd>
                    {{
                      i.adoptiveProvider
                        ? i.adoptiveProvider.providerId + ' · ' + i.adoptiveProvider.name
                        : 'Not recorded'
                    }}
                  </dd>
                </div>
                <div>
                  <dt>Title IV-E foster care episode</dt>
                  <dd>
                    {{
                      i.fosterCare
                        ? 'Removed ' +
                          date(i.fosterCare.removedOn) +
                          ' · ' +
                          (i.fosterCare.outcome
                            ? codes.label('ive-outcome', i.fosterCare.outcome)
                            : 'Not determined')
                        : 'None recorded'
                    }}
                  </dd>
                </div>
              } @else {
                <div>
                  <dt>Guardian ID</dt>
                  <dd>{{ i.guardian ? i.guardian.providerId + ' · ' + i.guardian.name : 'Not recorded' }}</dd>
                </div>
              }
              @if (d.kind === 'redetermination') {
                <div>
                  <dt>
                    {{ d.program === 'adoption' ? 'Date of adoption decree' : 'Date of guardianship decree' }}
                  </dt>
                  <dd>{{ i.decreeOn ? date(i.decreeOn) : 'Not recorded' }}</dd>
                </div>
              }
            </dl>
          </section>
        </div>
      </div>
    </section>

    @if (d.sectionB4; as b) {
      <section class="ds-card ds-banded block" aria-labelledby="b4-h">
        <header><h2 id="b4-h">Section B. 4. AFDC eligible (from the IV-E foster care episode)</h2></header>
        <div class="ds-card-body">
          @if (!b.approved) {
            <p class="ds-muted">The IV-E foster care determination is not approved yet.</p>
          }
          <div class="ds-detail-groups">
            <section class="ds-detail-group">
              <h3><ds-icon name="home" [size]="20" />Removal</h3>
              <dl class="ds-dl facts">
                <div>
                  <dt>Removal court order date</dt>
                  <dd>{{ b.removalCourtOrderOn ? date(b.removalCourtOrderOn) : 'Not applicable' }}</dd>
                </div>
                <div>
                  <dt>VPA removal date</dt>
                  <dd>{{ b.vpaRemovalOn ? date(b.vpaRemovalOn) : 'Not applicable' }}</dd>
                </div>
                <div>
                  <dt>4b. Was the child removed from a specified relative</dt>
                  <dd>{{ yn(b.removedFromRelative) }}</dd>
                </div>
              </dl>
            </section>
            <section class="ds-detail-group">
              <h3><ds-icon name="attach_money" [size]="20" />Deprivation and income</h3>
              <dl class="ds-dl facts">
                <div>
                  <dt>4c. Was the child deprived of parental support</dt>
                  <dd>{{ yn(b.deprived) }}</dd>
                </div>
                <div>
                  <dt>4d. Removal household income and resources</dt>
                  <dd>{{ yn(b.incomeAndResources) }}</dd>
                </div>
                <div>
                  <dt>AFDC eligibility met</dt>
                  <dd>{{ yn(b.afdcMet) }}</dd>
                </div>
                <div>
                  <dt>Was income and assets met</dt>
                  <dd>{{ yn(b.incomeAndAssetsMet) }}</dd>
                </div>
              </dl>
            </section>
          </div>
        </div>
      </section>
    }
    @if (d.sectionC; as c) {
      <section class="ds-card ds-banded block" aria-labelledby="sc-h">
        <header><h2 id="sc-h">Section C. Title IV-E eligibility determination</h2></header>
        <div class="ds-card-body">
          <dl class="ds-dl facts">
            <div>
              <dt>Child applicable assessment date</dt>
              <dd>{{ c.acaDate ? date(c.acaDate) : 'Not sent' }}</dd>
            </div>
            <div>
              <dt>Child applicability status</dt>
              <dd>{{ c.acaStatus ? codes.label('ive-aca-status', c.acaStatus) : 'Not approved' }}</dd>
            </div>
            <div>
              <dt>Date of finalization adoption (date of decree)</dt>
              <dd>{{ c.decreeOn ? date(c.decreeOn) : 'Not recorded' }}</dd>
            </div>
          </dl>
          <p class="ds-muted">The start date of adoption assistance is on the worksheet below.</p>
        </div>
      </section>
    }
    @if (d.kind === 'redetermination') {
      <section class="ds-card ds-banded block" aria-labelledby="xd-h">
        <header><h2 id="xd-h">Disability, education, employment and employment barrier details</h2></header>
        <div class="ds-card-body">
          @if (d.extendedDetails; as x) {
            @for (g of groups; track g.key) {
              <table class="results">
                <caption class="h3">
                  {{
                    g.label
                  }}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">{{ g.name }}</th>
                    @if (g.key === 'education') {
                      <th scope="col">Type of class</th>
                    }
                    <th scope="col">Start date</th>
                    <th scope="col">End date</th>
                    @if (g.key === 'employment') {
                      <th scope="col">Number of working hours</th>
                    }
                    <th scope="col">Meets</th>
                  </tr>
                </thead>
                <tbody>
                  @for (r of x[g.key]; track $index) {
                    <tr>
                      <td>{{ name(g.key, r) }}</td>
                      @if (g.key === 'education') {
                        <td>{{ r.type ? codes.label('education-level', r.type) : '—' }}</td>
                      }
                      <td>{{ r.fromOn ? date(r.fromOn) : '—' }}</td>
                      <td>{{ r.toOn ? date(r.toOn) : '—' }}</td>
                      @if (g.key === 'employment') {
                        <td>{{ r.hours ?? '—' }}</td>
                      }
                      <td>
                        {{
                          r.condition ? codes.label('extended-care-condition', r.condition) : 'No condition'
                        }}
                      </td>
                    </tr>
                  } @empty {
                    <tr>
                      <td
                        [attr.colspan]="g.key === 'barrier' || g.key === 'disability' ? 4 : 5"
                        class="ds-muted"
                      >
                        None recorded on the person.
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            }
          } @else {
            <p class="ds-muted">The youth is outside the 18–21 ages today, so no details are read.</p>
          }
        </div>
      </section>
    }
  `,
})
export class AssistanceDetailsComponent implements OnInit {
  protected readonly codes = inject(CodeLabels);
  readonly view = input.required<AssistanceView>();
  protected readonly date = shortDate;
  protected readonly groups = [
    { key: 'disability', label: 'Disability details', name: 'Child disability type' },
    { key: 'education', label: 'Education details', name: 'School name' },
    { key: 'employment', label: 'Employment details', name: 'Employer name' },
    {
      key: 'barrier',
      label: 'Employment barrier details (promote to employment)',
      name: 'Name of program or activity',
    },
  ] as const;

  async ngOnInit(): Promise<void> {
    await this.codes.load('sex', 'education-level', 'extended-care-condition', 'health-record-type');
  }

  protected parents() {
    const p = this.view().identity.adoptiveParents;
    return [p[0] ?? null, p[1] ?? null];
  }

  protected yn(v: string | null): string {
    return v ? (YES_NO[v] ?? v) : 'Not determined';
  }

  protected name(group: string, r: ExtendedDetail): string {
    return group === 'disability' ? this.codes.label('health-record-type', r.name) : r.name;
  }
}
