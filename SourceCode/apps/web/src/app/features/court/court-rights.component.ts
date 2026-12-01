import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  type OnInit,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlertComponent, IconComponent, shortDate } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { agencyToday } from '../../core/session/session.service';
import { CodeLabels } from '../../shared/labels';
import type { CourtView, RightsDetails } from './court-types';

export const COURT_RIGHTS_CODES = [
  'tpr-status',
  'tpr-method-of-service',
  'tpr-termination',
  'tpr-appeal-decision',
  'tpr-relationship',
] as const;

type Row = CourtView['parentalRights'][number];
interface Draft extends RightsDetails {
  childPersonId: string;
  parentPersonId: string;
  decision: 'granted' | 'denied';
  status: string;
  effectiveOn: string;
}

/**
 * Increment 177: the CJAMS Termination of Parental Rights (MAP r304-319; S-ADP r67): per parent the
 * service, granted or denied, contested, petition and decision dates, relationship, termination
 * type, and the appeal block, which is added later by changing the record.
 */
@Component({
  selector: 'ccwis-court-rights',
  imports: [IconComponent, FormsModule, AlertComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './court-rights.component.html',
  styleUrl: './court-section.component.css',
})
export class CourtRightsComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly court = input.required<CourtView>();
  /** Increment 280: the child chosen first (the adoption planning page's child). */
  readonly child = input<string>('');
  readonly changed = output<string>();

  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly editing = signal<string | null>(null);
  protected readonly date = shortDate;
  protected draft: Draft = this.blank();
  protected appeal: RightsDetails = {};

  ngOnInit(): void {
    this.draft.childPersonId ||= this.child();
  }

  /**
   * Increment 189 (ADP-12): per child, whether the rights of the case's parents ended (granted and
   * not under appeal) and the dates of the first two terminations.
   */
  protected childCards() {
    const c = this.court();
    return c.children.map((child) => {
      const ended = c.parentalRights
        .filter((r) => r.childPersonId === child.id && r.decision !== 'denied' && !r.appealed)
        .sort((a, b) => a.effectiveOn.localeCompare(b.effectiveOn));
      const parents = new Set(ended.map((r) => r.parentPersonId));
      const all = c.parents.length > 0 && c.parents.every((p) => parents.has(p.id));
      return {
        id: child.id,
        name: child.name,
        status: all ? 'Terminated' : ended.length ? 'Partially terminated' : 'Not terminated',
        parent1On: ended[0]?.effectiveOn ?? null,
        parent2On: ended[1]?.effectiveOn ?? null,
      };
    });
  }

  /**
   * Increment 280 (ADP1-33): choosing a parent of a child whose TPR is already recorded for the other
   * parent starts from that record (the same petition and order): the decision, contested or not,
   * the petition and decision dates, the status and its date. The worker can change them.
   */
  protected pickParent(id: string): void {
    const d = this.draft;
    d.parentPersonId = id;
    const prior = this.court().parentalRights.find(
      (r) => r.childPersonId === d.childPersonId && r.parentPersonId !== id && r.details?.decisionOn,
    );
    if (!id || !prior?.details) return;
    d.decision = prior.decision === 'denied' ? 'denied' : 'granted';
    if (prior.details.contested) d.contested = prior.details.contested;
    if (prior.details.petitionOn) d.petitionOn = prior.details.petitionOn;
    d.decisionOn = prior.details.decisionOn ?? d.decisionOn;
    if (d.decision === 'granted') {
      d.status ||= prior.status;
      d.effectiveOn = prior.effectiveOn;
    }
  }

  protected startEdit(r: Row): void {
    this.appeal = { ...(r.details ?? {}) };
    this.editing.set(r.id);
  }

  protected complete(): boolean {
    const d = this.draft;
    return (
      !!d.childPersonId &&
      !!d.parentPersonId &&
      !!d.petitionOn &&
      !!d.decisionOn &&
      (d.decision === 'denied' || (!!d.status && !!d.effectiveOn))
    );
  }

  protected record = () =>
    this.run(async () => {
      const { childPersonId, parentPersonId, decision, status, effectiveOn, ...details } = this.draft;
      await this.api.courtPost(`cases/${this.court().caseId}/parental-rights`, {
        childPersonId,
        parentPersonId,
        decision,
        ...(decision === 'granted' ? { status, effectiveOn } : { effectiveOn: details.decisionOn }),
        details: this.clean(details),
      });
      this.draft = this.blank();
      return 'Parental rights recorded.';
    });

  protected saveAppeal = (r: Row) =>
    this.run(async () => {
      await this.api.courtPut(
        `parental-rights/${r.id}`,
        { details: this.clean(this.appeal) },
        r.version ?? 0,
      );
      this.editing.set(null);
      return 'Termination of parental rights updated.';
    });

  private clean(d: RightsDetails): RightsDetails {
    return Object.fromEntries(
      Object.entries(d).filter(([, v]) => v !== '' && v !== undefined && v !== null),
    ) as RightsDetails;
  }

  private blank(): Draft {
    return {
      childPersonId: this.child(),
      parentPersonId: '',
      decision: 'granted',
      status: '',
      effectiveOn: agencyToday(),
      petitionOn: '',
      decisionOn: agencyToday(),
    };
  }

  private async run(work: () => Promise<string>): Promise<void> {
    this.problem.set(null);
    this.busy.set(true);
    try {
      this.changed.emit(await work());
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
