import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlertComponent, IconComponent, shortDate } from '@ccwis/design/angular';
import { CcwisApi, type PlanItem, type ServiceCaseView } from '../../core/api/ccwis-api';
import { problemText, toProblem } from '../../core/api/api';
import { CodeLabels, personName } from '../../shared/labels';

/** The Person Responsible value that names the caseworker (increment 236, OOH-38). */
export const CASEWORKER = '__caseworker';

/** Increment 236 (spec part B, B12): the instruction and the toast, word for word. */
export const PLAN_TREE_TEXT = {
  instruction:
    'Please select a GOAL and click save icon. Then enter the relevant OBJECTIVE information and click Save. Lastly enter the ACTION details and click Save.',
  actionCreated: 'Action is created successfully',
} as const;

function blankAction() {
  return {
    text: '',
    responsiblePersonId: '',
    startOn: '',
    endOn: '',
    status: '',
    comments: '',
    people: {} as Record<string, boolean>,
  };
}
type ActionDraft = ReturnType<typeof blankAction>;

function blankObjective() {
  return {
    text: '',
    status: '',
    needs: {} as Record<string, boolean>,
    strengths: {} as Record<string, boolean>,
  };
}
type ObjectiveDraft = ReturnType<typeof blankObjective>;

const picked = (r: Record<string, boolean>) => Object.keys(r).filter((k) => r[k]);

/**
 * The service plan's goals, the objectives under each goal and the actions that reach them (FD 03).
 * Increment 123 (CJAMS Add Action): an action names the persons benefiting, the person responsible
 * and its start and target dates; which of these are required is configuration
 * (casework.plan-item-required) and the server enforces it. Increment 151 (CJAMS): the goal is
 * chosen from the goal list with a Status, the action dates lie within the plan period, and the
 * Instructions box explains the order.
 * Increment 236 (out-of-home spec part B, B12; OOH-38): the instruction word for word; ADD OBJECTIVE
 * with Related Needs, Related Strengths and Status; the action's Action Name, Persons Benefiting*,
 * Person Responsible* (a person on the case or the caseworker), Start Date*, End Date*, Status* and
 * Comments; the action grid; the toast "Action is created successfully".
 */
@Component({
  selector: 'ccwis-service-plan-tree',
  imports: [FormsModule, IconComponent, AlertComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './service-case-page.component.css',
  templateUrl: './service-plan-tree.component.html',
  styles: `
    /* The goal and objective lists keep the panel's width: a wide actions table scrolls in its own
       box instead of stretching the list (and every form under it) past the panel edge. */
    .tree,
    .sub {
      grid-template-columns: minmax(0, 1fr);
    }
    .tree > li,
    .sub > li {
      min-width: 0;
    }
    /* Checkbox groups (persons benefiting, related needs and strengths) wrap as a flowing list. */
    .people {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2) var(--space-4);
      min-width: 0;
    }
    .people > .ds-check {
      margin: 0;
    }
    .row > .ds-field.responsible:not(#ds-x) {
      flex: 1.3 1 15rem;
    }
    /* The group's heading reads like the field labels above it. */
    .people > legend {
      padding: 0;
      margin-bottom: 0.25rem;
      font-weight: 600;
    }
    .grid-wrap {
      overflow-x: auto;
      margin: 0.4rem 0 0 1.4rem;
    }
    .actions {
      width: 100%;
      border-collapse: collapse;
    }
    /* Global alignment pass: the actions table keeps readable columns and scrolls in its box when
       the panel is narrow (it no longer squeezes dates onto three lines). */
    .actions {
      min-width: 46rem;
    }
    .actions .nowrap {
      white-space: nowrap;
    }
    .actions tbody th[scope='row'] {
      min-width: 11rem;
    }
    .actions th,
    .actions td {
      text-align: left;
      vertical-align: top;
      padding: 0.3rem 0.5rem;
      border-bottom: 1px solid var(--border);
    }
    .actions th[scope='row'] {
      font-weight: 400;
    }
  `,
})
export class ServicePlanTreeComponent {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly case = input.required<ServiceCaseView>();
  readonly editable = input(false);
  readonly changed = output<string>();

  protected readonly text = PLAN_TREE_TEXT;
  protected readonly caseworker = CASEWORKER;
  protected readonly busy = signal(false);
  protected readonly problem = signal('');
  protected readonly adding = signal('');
  protected readonly name = personName;
  protected readonly date = shortDate;
  protected newGoal = '';
  protected newGoalStatus = '';
  private drafts: Record<string, ActionDraft> = {};
  private objectives: Record<string, ObjectiveDraft> = {};

  constructor() {
    void this.codes.load('service-plan-goal', 'plan-item-status', 'need', 'strength');
  }

  protected readonly goals = computed(() => (this.case().plan?.items ?? []).filter((i) => i.kind === 'goal'));

  protected children(parent: PlanItem): PlanItem[] {
    return (this.case().plan?.items ?? []).filter((i) => i.parentId === parent.id);
  }

  protected member(personId: string): string {
    return personName(this.case().members.find((m) => m.personId === personId)?.person);
  }

  protected members(ids: readonly string[]): string {
    return ids.map((id) => this.member(id)).join(', ');
  }

  protected labels(table: string, keys: readonly string[]): string {
    return keys.map((k) => this.codes.label(table, k)).join(', ');
  }

  protected responsibleOf(a: PlanItem): string {
    return [a.responsiblePersonId ? this.member(a.responsiblePersonId) : '', a.responsible ?? '']
      .filter(Boolean)
      .join(', ');
  }

  protected draft(objectiveId: string): ActionDraft {
    return (this.drafts[objectiveId] ??= blankAction());
  }

  protected objective(goalId: string): ObjectiveDraft {
    return (this.objectives[goalId] ??= blankObjective());
  }

  protected actionReady(d: ActionDraft): boolean {
    return Boolean(
      d.text.trim().length >= 3 &&
      d.responsiblePersonId &&
      d.startOn &&
      d.endOn &&
      d.status &&
      picked(d.people).length,
    );
  }

  protected addGoal = () =>
    this.save(
      {
        kind: 'goal',
        code: this.newGoal,
        text: this.codes.label('service-plan-goal', this.newGoal),
        status: this.newGoalStatus,
      },
      'Goal added.',
      () => {
        this.newGoal = '';
        this.newGoalStatus = '';
      },
    );

  protected addObjective = (goal: PlanItem) => {
    const d = this.objective(goal.id);
    return this.save(
      {
        kind: 'objective',
        parentId: goal.id,
        text: d.text,
        status: d.status,
        relatedNeeds: picked(d.needs),
        relatedStrengths: picked(d.strengths),
      },
      'Objective added.',
      () => {
        this.objectives[goal.id] = blankObjective();
        this.adding.set('');
      },
    );
  };

  protected addAction = (objective: PlanItem) => {
    const d = this.draft(objective.id);
    const worker = d.responsiblePersonId === CASEWORKER;
    return this.save(
      {
        kind: 'action',
        parentId: objective.id,
        text: d.text,
        ...(worker
          ? { responsible: `Caseworker: ${this.case().worker?.name ?? ''}`.trim() }
          : d.responsiblePersonId
            ? { responsiblePersonId: d.responsiblePersonId }
            : {}),
        ...(d.startOn ? { startOn: d.startOn } : {}),
        ...(d.endOn ? { endOn: d.endOn } : {}),
        ...(d.status ? { status: d.status } : {}),
        ...(d.comments.trim() ? { comments: d.comments.trim() } : {}),
        beneficiaryPersonIds: picked(d.people),
      },
      PLAN_TREE_TEXT.actionCreated,
      () => (this.drafts[objective.id] = blankAction()),
    );
  };

  protected remove = (item: PlanItem) =>
    this.run(
      () => this.api.casework(`plans/${this.case().plan?.id}/items/${item.id}/remove`),
      `${item.kind[0]?.toUpperCase()}${item.kind.slice(1)} removed.`,
    );

  private save(body: object, message: string, reset: () => void): Promise<void> {
    return this.run(async () => {
      await this.api.casework(`plans/${this.case().plan?.id}/items`, body);
      reset();
    }, message);
  }

  private async run(work: () => Promise<unknown>, message: string): Promise<void> {
    this.busy.set(true);
    this.problem.set('');
    try {
      await work();
      this.changed.emit(message);
    } catch (err) {
      const p = toProblem(err);
      this.problem.set(problemText(p)); // Increment 181 (O-9): each message once.
    } finally {
      this.busy.set(false);
    }
  }
}
