import { ChangeDetectionStrategy, Component, inject, input, type OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  AlertComponent,
  RecordHeaderComponent,
  RecordLayoutComponent,
  type StripItem,
  type WidgetPerson,
  SectionMenuComponent,
} from '@ccwis/design/angular';
import { financeCaseSections } from '../../shared/page-menus';
import { CcwisApi } from '../../core/api/ccwis-api';
import type { FinanceCaseRef } from '../../core/api/casework-types';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { UiSettings } from '../../core/ui-settings.service';
import { GlanceRailComponent } from '../../shared/glance-rail.component';
import { CodeLabels, personName } from '../../shared/labels';
import { jumpTo } from '../../shared/section-jump';
import { ExpensesSectionComponent } from './expenses-section.component';
import { PurchasesSectionComponent } from './purchases-section.component';

interface FinanceCaseSummary extends FinanceCaseRef {
  readonly hasExpenses: boolean;
  readonly hasPurchases: boolean;
}

/**
 * A case's finance records for finance staff (increment 58, Q47-2). Finance staff have no casework
 * access; an approval item on a case opens this page, which shows the case's provider expenses and
 * purchase authorizations read-only. Decisions stay in the approval queue, except the fiscal
 * supervisor's funding approval (increment 168), which is made here and confirmed on the page.
 * Increment 196: the record layout (section links left, the records, a rail of the case's people).
 */
@Component({
  selector: 'ccwis-finance-case',
  imports: [
    AlertComponent,
    RecordHeaderComponent,
    RouterLink,
    ExpensesSectionComponent,
    PurchasesSectionComponent,
    RecordLayoutComponent,
    GlanceRailComponent,
    SectionMenuComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nav aria-label="Breadcrumb" class="crumbs">
      <a routerLink="/app/home">Workspace</a> › <a routerLink="/app/work/approvals">Approvals</a> ›
      <span aria-current="page">Case finance records</span>
    </nav>
    <ds-record-header
      [title]="summary() ? 'Case ' + summary()!.caseNumber + ': finance records' : 'Case finance records'"
    />
    <p class="intro">
      Provider expenses and purchase authorizations of the case. Decide them in the approval queue.
    </p>
    @if (notice()) {
      <ds-alert type="success">{{ notice() }}</ds-alert>
    }
    @if (problem(); as p) {
      <ds-alert type="error" heading="That did not work" [reference]="p.reference">{{ p.message }}</ds-alert>
    }
    @if (summary(); as s) {
      <ds-record-layout
        stickyRail
        railLabel="Case finance at a glance"
        [menu]="sections(s).length > 1 ? ui.sectionMenu() : 'horizontal'"
      >
        @if (sections(s).length > 1) {
          <ds-section-menu
            sectionMenu
            mode="links"
            label="Finance record sections"
            [groups]="[{ items: sections(s) }]"
            [orientation]="ui.sectionMenu()"
          />
        }
        <ccwis-glance-rail
          rail
          label="Case finance at a glance"
          [figures]="figures(s)"
          [people]="people(s)"
          peopleHeading="Case members"
          (picked)="jump($event)"
        />
        <p><a routerLink="/app/work/approvals">Back to the approval queue</a></p>
        @if (s.hasExpenses) {
          <ccwis-expenses-section [case]="s" (changed)="notice.set($event)" />
        }
        @if (s.hasPurchases) {
          <ccwis-purchases-section [case]="s" (changed)="notice.set($event)" />
        }
      </ds-record-layout>
    }
  `,
  styles: `
    .crumbs {
      font-size: var(--text-sm);
      margin-bottom: var(--space-2);
    }
    .intro {
      color: var(--muted);
      margin: var(--space-2) 0 0;
    }
    ds-record-layout {
      margin-top: var(--space-4);
    }
  `,
})
export class FinanceCaseComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly codes = inject(CodeLabels);
  protected readonly ui = inject(UiSettings);
  readonly caseId = input.required<string>();
  protected readonly summary = signal<FinanceCaseSummary | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly notice = signal<string | null>(null);

  protected readonly sections = financeCaseSections;

  /** Increment 196: the rail's figures and people, from the summary already loaded. */
  protected figures(s: FinanceCaseSummary): StripItem[] {
    const inCare = (s.removals ?? []).filter((r) => r.placements.some((p) => p.status === 'active'));
    return [
      { key: 'members', label: 'Members', value: s.members.length, tone: 'neutral', icon: 'people' },
      ...(s.removals
        ? [
            {
              key: 'care',
              label: 'Children placed',
              value: inCare.length,
              tone: 'info' as const,
              icon: 'home',
            },
          ]
        : []),
      {
        key: 'ex-h',
        label: 'Expense records',
        value: s.hasExpenses ? 'Yes' : 'None',
        tone: 'neutral',
        icon: 'receipt_long',
        action: s.hasExpenses,
      },
      {
        key: 'pa-h',
        label: 'Purchase records',
        value: s.hasPurchases ? 'Yes' : 'None',
        tone: 'neutral',
        icon: 'shopping_cart',
        action: s.hasPurchases,
      },
    ];
  }

  protected people(s: FinanceCaseSummary): WidgetPerson[] {
    return s.members.map((m) => ({
      id: m.personId,
      name: personName(m.person),
      roles: m.roles.map((r) => this.codes.label('case-member-role', r)),
    }));
  }

  protected readonly jump = jumpTo;

  async ngOnInit(): Promise<void> {
    try {
      await this.codes.load('case-member-role').catch(() => undefined);
      this.summary.set(await this.api.financeGet<FinanceCaseSummary>(`cases/${this.caseId()}/summary`));
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }
}
