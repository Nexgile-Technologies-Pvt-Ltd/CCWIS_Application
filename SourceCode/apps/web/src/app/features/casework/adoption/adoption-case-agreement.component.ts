import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import {
  AlertComponent,
  EmptyStateComponent,
  IconComponent,
  SectionMenuComponent,
  shortDate,
} from '@ccwis/design/angular';
import type { AdoptionAgreementList } from '../../../core/api/adoption-subsidy-types';
import { type ApiProblem, toProblem } from '../../../core/api/api';
import { CcwisApi, type ServiceCaseView } from '../../../core/api/ccwis-api';
import { DocumentsPanelComponent } from '../../../shared/documents-panel.component';
import { ageText, CodeLabels, personName } from '../../../shared/labels';
import { personIdOf } from '../../../shared/person-id';
import { SubsidyAnnualReviewsComponent } from '../../finance/subsidy-annual-reviews.component';
import { SubsidyAgreementChangesComponent } from '../../finance/subsidy-changes.component';
import { SubsidyRatePeriodsComponent } from '../../finance/subsidy-rate-periods.component';
import { SubsidySuspensionsComponent } from '../../finance/subsidy-suspensions.component';
import {
  AGREEMENT_DOCUMENTS_TAB,
  type AgreementDocumentsSub,
  adoptionCaseChild,
  agreementDocumentsMenu,
  agreementDocumentsSub,
} from './adoption-case-agreement';
import { AdoptionSubsidyReviewComponent } from './adoption-subsidy-review.component';

/**
 * Increment 284 (ADP4-38, the docx "Manage an adoption case"): the adoption case's "Agreement
 * documents" tab. The client header (name, person ID, date of birth, gender) and a horizontal menu:
 * Subsidy agreement (the agreement moved at Create the adoption case, read only with every value and
 * its documents — defect D11 not copied), Subsidy rates, Annual reviews, Suspension of payments,
 * Agreement changes (switch the adoptive parent, extension to 21) and Subsidy downloads. The family
 * worker of an open case works the rates, reviews, suspensions and changes; the supervisor decides
 * them in each tab. `?sub=` opens a tab (the inbox links and the rail).
 */
@Component({
  selector: 'ccwis-adoption-case-agreement',
  imports: [
    AlertComponent,
    EmptyStateComponent,
    IconComponent,
    SectionMenuComponent,
    DocumentsPanelComponent,
    AdoptionSubsidyReviewComponent,
    SubsidyRatePeriodsComponent,
    SubsidyAnnualReviewsComponent,
    SubsidySuspensionsComponent,
    SubsidyAgreementChangesComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let c = case();
    <section class="ds-card ds-banded" aria-labelledby="adoc-h">
      <header>
        <h2 id="adoc-h"><ds-icon name="folder" [size]="20" /> Agreement documents</h2>
      </header>
      <div class="ds-card-body ds-stack">
        @if (problem(); as p) {
          <ds-alert type="error" heading="The agreement could not be loaded" [reference]="p.reference">
            <p>{{ p.message }}</p>
          </ds-alert>
        }
        @if (childMember(); as m) {
          <dl class="ds-dl client" aria-label="Client">
            <dt>Client name</dt>
            <dd>{{ name(m.person) }}</dd>
            <dt>Person ID</dt>
            <dd>{{ m.person ? personId(m.person) : '—' }}</dd>
            <dt>Date of birth</dt>
            <dd>
              {{
                m.person?.birthDate ? date(m.person!.birthDate!) + ' (' + age(m.person!.birthDate) + ')' : '—'
              }}
            </dd>
            <dt>Gender</dt>
            <dd>{{ m.person?.sex ? codes.label('sex', m.person!.sex!) : '—' }}</dd>
          </dl>
          <ds-section-menu
            label="Agreement documents tabs"
            idPrefix="adoc-"
            panel="adoc-panel"
            orientation="horizontal"
            [groups]="menu"
            [current]="tab()"
            (selected)="pick($any($event))"
          />
          <div id="adoc-panel" role="tabpanel" [attr.aria-labelledby]="'adoc-' + tab()" class="ds-stack">
            @switch (tab()) {
              @case ('agreement') {
                @if (current(); as a) {
                  <ccwis-adoption-subsidy-review [agreement]="a" (decided)="changed.emit($event)" />
                  <ccwis-documents-panel
                    subjectType="finance.subsidy-agreement"
                    [subjectId]="a.id"
                    [canUpload]="!!list()?.canEdit"
                    heading="Adoption subsidy documents"
                    defaultCategory="case-records"
                  />
                } @else if (list()) {
                  <ds-empty-state
                    title="No adoption subsidy agreement on this case"
                    text="The adoption subsidy agreement moves here when the adoption case is created at break the link."
                    art="documents"
                  />
                }
              }
              @case ('rates') {
                <ccwis-subsidy-rate-periods
                  [caseId]="c.id"
                  [childPersonId]="m.personId"
                  program="adoption"
                  [editable]="editable()"
                  (changed)="changed.emit($event)"
                />
              }
              @case ('reviews') {
                <ccwis-subsidy-annual-reviews
                  [caseId]="c.id"
                  [childPersonId]="m.personId"
                  program="adoption"
                  [editable]="editable()"
                  (changed)="changed.emit($event)"
                />
              }
              @case ('suspensions') {
                <ccwis-subsidy-suspensions
                  [caseId]="c.id"
                  [childPersonId]="m.personId"
                  program="adoption"
                  [editable]="editable()"
                  (changed)="changed.emit($event)"
                />
              }
              @case ('changes') {
                <ccwis-subsidy-agreement-changes
                  [caseId]="c.id"
                  [childPersonId]="m.personId"
                  program="adoption"
                  [editable]="editable()"
                  [rateLink]="['/app/casework/cases', c.id, 'agreement-documents', 'rates']"
                  (changed)="changed.emit($event)"
                />
              }
              @case ('downloads') {
                @if (current(); as a) {
                  <p>
                    <button type="button" class="ds-btn" (click)="print()">
                      <ds-icon name="print" [size]="18" /> Print the adoption subsidy agreement
                    </button>
                  </p>
                  <ccwis-documents-panel
                    subjectType="finance.subsidy-agreement"
                    [subjectId]="a.id"
                    [canUpload]="false"
                    heading="Agreement documents to download"
                    defaultCategory="case-records"
                  />
                } @else {
                  <p class="ds-muted">Nothing to download: this case has no adoption subsidy agreement.</p>
                }
              }
            }
          </div>
        } @else {
          <p class="ds-muted">This case has no child.</p>
        }
      </div>
    </section>
  `,
  styles: `
    h2 {
      display: flex;
      align-items: center;
      gap: var(--space-2);
    }
  `,
})
export class AdoptionCaseAgreementComponent {
  private readonly api = inject(CcwisApi);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  protected readonly codes = inject(CodeLabels);
  readonly case = input.required<ServiceCaseView>();
  /** The sub-tab from the address (`?sub=`). */
  readonly sub = input<string | undefined>(undefined);
  readonly changed = output<string>();

  protected readonly menu = agreementDocumentsMenu();
  protected readonly tab = linkedSignal<AgreementDocumentsSub>(() => agreementDocumentsSub(this.sub()));
  protected readonly list = signal<AdoptionAgreementList | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly name = personName;
  protected readonly personId = personIdOf;
  protected readonly date = shortDate;
  protected readonly age = ageText;
  protected readonly childMember = computed(() => {
    const id = adoptionCaseChild(this.case());
    return this.case().members.find((m) => m.personId === id) ?? null;
  });
  /** The agreement in force (the latest that is not denied), else the latest. */
  protected readonly current = computed(() => {
    const rows = this.list()?.agreements ?? [];
    return rows.find((a) => a.status !== 'denied') ?? rows[0] ?? null;
  });
  protected readonly editable = computed(() => this.case().isFamilyWorker && this.case().status === 'open');

  constructor() {
    void this.codes.load('sex', 'subsidy-agreement-type').catch(() => undefined);
    effect(() => {
      const [caseId, child] = [this.case().id, this.childMember()?.personId];
      this.case();
      untracked(() => void (child ? this.load(caseId, child) : undefined));
    });
  }

  private async load(caseId: string, child: string): Promise<void> {
    try {
      this.list.set(
        await this.api.financeGet<AdoptionAgreementList>(
          `cases/${caseId}/adoption-subsidy-agreements?childPersonId=${child}`,
        ),
      );
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  /** A sub-tab picked: shown, and kept in the address (the rail's and the inbox's links use it). */
  protected pick(sub: AgreementDocumentsSub): void {
    this.tab.set(sub);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { tab: AGREEMENT_DOCUMENTS_TAB, sub },
      replaceUrl: true,
    });
  }

  protected print(): void {
    window.print();
  }
}
