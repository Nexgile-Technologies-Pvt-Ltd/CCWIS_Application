import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { shortDate } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import type { PlanItem, ServiceCaseView } from '../../core/api/casework-types';
import { toProblem } from '../../core/api/api';
import { CodeLabels, personName } from '../../shared/labels';
import { PlanCandidacyComponent } from './plan-candidacy.component';
import { PLAN_MESSAGES, PLAN_TEXT } from './plan-start.component';

interface ItemDraft {
  code: string;
  status: string;
  need: string;
  strength: string;
  responsiblePersonId: string;
  startOn: string;
  endOn: string;
  comments: string;
}

/**
 * The in-home service plan, CJAMS parity (increment 92): the plan's name and period, goal progress,
 * each item's goal, status, needs and strengths (progress is recorded on an approved version too),
 * and the per-child candidacy determination (Family First prevention or traditional, EBP referral).
 */
@Component({
  selector: 'ccwis-service-plan-extras',
  imports: [FormsModule, NgTemplateOutlet, PlanCandidacyComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let p = case().plan;
    @if (p) {
      @if (problem(); as e) {
        <p class="ds-error" role="alert">{{ e }}</p>
      }
      <section class="block" aria-labelledby="ph-h">
        <h3 class="h3 band" id="ph-h">Plan</h3>
        @if (editable()) {
          <!-- Increment 151 (CJAMS Add Service Plan): name, start and end are required. -->
          <form class="row" (ngSubmit)="saveHeader()" novalidate>
            <div class="ds-field">
              <!-- Increment 236 (B12): "Service Plan Name*" with the hint "Last Name Family Service Plan". -->
              <label for="ph-name">Service Plan Name <span class="ds-req">(required)</span></label>
              <p class="ds-hint" id="ph-name-h">{{ text.nameHint }}</p>
              <input id="ph-name" name="phName" aria-describedby="ph-name-h" [(ngModel)]="header.name" />
              @if (tried() && !header.name.trim()) {
                <p class="ds-error">{{ messages.name }}</p>
              }
            </div>
            <div class="ds-field">
              <label for="ph-start">Start Date <span class="ds-req">(required)</span></label>
              <input id="ph-start" name="phStart" type="date" [(ngModel)]="header.startOn" />
              @if (tried() && !header.startOn) {
                <p class="ds-error">{{ messages.startOn }}</p>
              }
            </div>
            <div class="ds-field">
              <label for="ph-end">End Date <span class="ds-req">(required)</span></label>
              <input id="ph-end" name="phEnd" type="date" [(ngModel)]="header.endOn" />
              @if (tried() && !header.endOn) {
                <p class="ds-error">{{ messages.endOn }}</p>
              }
            </div>
            <button type="submit" class="ds-btn small" [disabled]="busy()">Save the plan details</button>
          </form>
        } @else {
          <p>
            <strong>{{ p.name || 'Service plan' }}</strong>
            @if (p.startOn) {
              · {{ date(p.startOn) }} to {{ p.endOn ? date(p.endOn) : '—' }}
            }
            @if (p.approvedOn) {
              · approved {{ date(p.approvedOn) }}
            }
          </p>
        }
      </section>

      <!-- Increment 236 (B12): goal progress moved to the plan card (service-plan-card.component.ts). -->
      @if (editable() || progressOnly()) {
        <section class="block" aria-labelledby="ip-h">
          <h3 class="h3" id="ip-h">
            {{ progressOnly() ? 'Record progress' : 'Goals, objectives and actions: details' }}
          </h3>
          <div class="items">
            @for (g of roots(p.items); track g.id) {
              <ng-container *ngTemplateOutlet="node; context: { $implicit: g, items: p.items }" />
            }
          </div>
          <ng-template #node let-i let-items="items">
            <details [class]="'node k-' + i.kind" open>
              <summary>
                <span class="who"
                  ><strong>{{ kindLabel(i.kind) }}</strong> {{ i.text }}
                  @if (i.code) {
                    <span class="ds-muted"> · {{ codes.label('service-plan-goal', i.code) }}</span>
                  }
                </span>
                <span class="st">Status: {{ codes.label('plan-item-status', i.status) }}</span>
              </summary>
              <div class="body">
                <div class="row">
                  @if (i.kind === 'goal' && editable()) {
                    <div class="ds-field wide">
                      <label [for]="'gc-' + i.id">Goal</label>
                      <select [id]="'gc-' + i.id" [name]="'gc-' + i.id" [(ngModel)]="draft(i).code">
                        <option value="">Choose…</option>
                        @for (o of codes.options('service-plan-goal'); track o.key) {
                          <option [value]="o.key">{{ o.label }}</option>
                        }
                      </select>
                    </div>
                  }
                  <div class="ds-field">
                    <label [for]="'st-' + i.id">Status</label>
                    <select [id]="'st-' + i.id" [name]="'st-' + i.id" [(ngModel)]="draft(i).status">
                      @for (o of codes.options('plan-item-status'); track o.key) {
                        <option [value]="o.key">{{ o.label }}</option>
                      }
                    </select>
                  </div>
                  @if (i.kind === 'objective' && editable()) {
                    <div class="ds-field">
                      <label [for]="'nd-' + i.id">Related need</label>
                      <select [id]="'nd-' + i.id" [name]="'nd-' + i.id" [(ngModel)]="draft(i).need">
                        <option value="">None</option>
                        @for (o of codes.options('need'); track o.key) {
                          <option [value]="o.key">{{ o.label }}</option>
                        }
                      </select>
                    </div>
                    <div class="ds-field">
                      <label [for]="'sg-' + i.id">Related strength</label>
                      <select [id]="'sg-' + i.id" [name]="'sg-' + i.id" [(ngModel)]="draft(i).strength">
                        <option value="">None</option>
                        @for (o of codes.options('strength'); track o.key) {
                          <option [value]="o.key">{{ o.label }}</option>
                        }
                      </select>
                    </div>
                  }
                  @if (i.kind === 'action' && editable()) {
                    <div class="ds-field">
                      <label [for]="'rp-' + i.id">Person responsible</label>
                      <select
                        [id]="'rp-' + i.id"
                        [name]="'rp-' + i.id"
                        [(ngModel)]="draft(i).responsiblePersonId"
                      >
                        <option value="">Not set</option>
                        @for (m of case().members; track m.personId) {
                          <option [value]="m.personId">{{ name(m.person) }}</option>
                        }
                      </select>
                    </div>
                    <div class="ds-field">
                      <label [for]="'as-' + i.id">Start</label>
                      <input
                        [id]="'as-' + i.id"
                        [name]="'as-' + i.id"
                        type="date"
                        [(ngModel)]="draft(i).startOn"
                      />
                    </div>
                    <div class="ds-field">
                      <label [for]="'ae-' + i.id">End</label>
                      <input
                        [id]="'ae-' + i.id"
                        [name]="'ae-' + i.id"
                        type="date"
                        [(ngModel)]="draft(i).endOn"
                      />
                    </div>
                  }
                  <div class="ds-field" [class.grow]="i.kind === 'action'">
                    <label [for]="'cm-' + i.id">Comments</label>
                    <input [id]="'cm-' + i.id" [name]="'cm-' + i.id" [(ngModel)]="draft(i).comments" />
                  </div>
                  <button type="button" class="ds-btn small" [disabled]="busy()" (click)="saveItem(i)">
                    Save<span class="sr-only"> {{ kindLabel(i.kind) }} {{ i.text }}</span>
                  </button>
                </div>
                @for (c of childrenOf(items, i); track c.id) {
                  <ng-container *ngTemplateOutlet="node; context: { $implicit: c, items: items }" />
                }
              </div>
            </details>
          </ng-template>
        </section>
      }

      <ccwis-plan-candidacy [case]="case()" [editable]="editable()" (changed)="changed.emit($event)" />
    }
  `,
  styleUrl: './service-plan-extras.component.css',
})
export class ServicePlanExtrasComponent {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly case = input.required<ServiceCaseView>();
  readonly canWork = input(false);
  readonly changed = output<string>();

  protected readonly busy = signal(false);
  protected readonly problem = signal('');
  protected readonly date = shortDate;
  protected readonly name = personName;
  protected header = { name: '', startOn: '', endOn: '' };
  protected readonly messages = PLAN_MESSAGES;
  protected readonly text = PLAN_TEXT;
  protected readonly tried = signal(false);
  private drafts: Record<string, ItemDraft> = {};
  private headerFor = '';

  protected readonly editable = computed(() => {
    const p = this.case().plan;
    return Boolean(this.canWork() && p && (p.status === 'draft' || p.status === 'returned'));
  });
  protected readonly progressOnly = computed(() =>
    Boolean(this.canWork() && this.case().plan?.status === 'approved'),
  );

  constructor() {
    effect(() => {
      const p = this.case().plan;
      const key = p ? `${p.id}:${p.name ?? ''}:${p.startOn ?? ''}:${p.endOn ?? ''}` : '';
      if (p && key !== this.headerFor) {
        this.headerFor = key;
        this.header = { name: p.name ?? '', startOn: p.startOn ?? '', endOn: p.endOn ?? '' };
      }
    });
    void this.codes.load('service-plan-goal', 'plan-item-status', 'need', 'strength');
  }

  protected roots(items: readonly PlanItem[]): PlanItem[] {
    const ids = new Set(items.map((i) => i.id));
    return items.filter((i) => !i.parentId || !ids.has(i.parentId));
  }

  protected childrenOf(items: readonly PlanItem[], parent: PlanItem): PlanItem[] {
    return items.filter((i) => i.parentId === parent.id);
  }

  protected kindLabel(kind: string): string {
    return kind === 'goal' ? 'Goal' : kind === 'objective' ? 'Objective' : 'Action';
  }

  protected draft(i: PlanItem): ItemDraft {
    return (this.drafts[i.id] ??= {
      code: i.code ?? '',
      status: i.status ?? 'in-progress',
      need: i.relatedNeeds?.[0] ?? '',
      strength: i.relatedStrengths?.[0] ?? '',
      responsiblePersonId: i.responsiblePersonId ?? '',
      startOn: i.startOn ?? '',
      endOn: i.endOn ?? '',
      comments: i.comments ?? '',
    });
  }

  protected saveHeader(): Promise<void> {
    const h = this.header;
    this.tried.set(true);
    if (!h.name.trim() || !h.startOn || !h.endOn) return Promise.resolve();
    return this.run(
      () =>
        this.api.caseworkPut(
          `plans/${this.case().plan!.id}/header`,
          {
            name: h.name.trim(),
            startOn: h.startOn,
            endOn: h.endOn,
          },
          this.case().plan?.version ?? 0, // Increment 132 (F4 phase 1): If-Match.
        ),
      'Plan details saved.',
    );
  }

  protected saveItem(i: PlanItem): Promise<void> {
    const d = this.draft(i);
    const body: Record<string, unknown> = { status: d.status, comments: d.comments?.trim() || null };
    if (this.editable()) {
      if (i.kind === 'goal') body['code'] = d.code || null;
      if (i.kind === 'objective') {
        body['relatedNeeds'] = d.need ? [d.need] : [];
        body['relatedStrengths'] = d.strength ? [d.strength] : [];
      }
      if (i.kind === 'action') {
        body['responsiblePersonId'] = d.responsiblePersonId || null;
        body['startOn'] = d.startOn || null;
        body['endOn'] = d.endOn || null;
      }
    }
    return this.run(
      () => this.api.caseworkPut(`plans/${this.case().plan!.id}/items/${i.id}`, body, i.version),
      'Saved.',
    );
  }

  private async run(work: () => Promise<unknown>, message: string): Promise<void> {
    this.busy.set(true);
    this.problem.set('');
    try {
      await work();
      this.drafts = {};
      this.headerFor = '';
      this.tried.set(false);
      this.changed.emit(message);
    } catch (err) {
      const p = toProblem(err);
      this.problem.set([p.message, ...p.details.map((x) => x.message)].join(' '));
    } finally {
      this.busy.set(false);
    }
  }
}
