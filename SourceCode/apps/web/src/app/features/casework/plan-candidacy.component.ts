import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlertComponent, shortDate } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { agencyToday } from '../../core/session/session.service';
import type { ServiceCaseView } from '../../core/api/casework-types';
import { toProblem } from '../../core/api/api';
import { CodeLabels, personName } from '../../shared/labels';
import { personIdOf } from '../../shared/person-id';
import { CandidacyHistoryComponent } from './candidacy-history.component';

interface CandidacyDraft {
  track: string;
  /** 'yes' | 'no' | '' — an explicit answer, never pre-ticked (increment 151). */
  candidate: string;
  determinedOn: string;
  criteria: Record<string, boolean>;
  /** 'yes' | 'no' | '' */
  ebpReferral: string;
  ebpUtilization: string;
  ebpReason: string;
  familyFirstAttested: boolean;
}
type Candidacy = NonNullable<ServiceCaseView['plan']>['candidacies'] extends (infer C)[] | undefined
  ? C
  : never;

/**
 * The CJAMS prompts (In-Home Services video, 28m24s–28m44s). Increment 236 (out-of-home spec part
 * B, B12): the question ends "Answer Y or N"; the CANS banner.
 */
export const CANDIDACY_TEXT = {
  prevention:
    'Does the child/youth have identified needs that place them at risk that can be addressed by offering services so that they are able to remain in their current home or with other family members? Answer Y or N',
  traditional:
    'There are factors that place the child at serious risk of removal and absent effective preventive services the plan is placement into foster care.',
  attestation:
    'Family First prevention services are the appropriate course of action for this child/family and they are within the target population for a specific evidence-based Service.',
  cans: 'Please fill CANS-F/CANS assessment',
} as const;

/**
 * The per-child candidacy determination on the service plan (increment 92, split out in 93).
 * Increment 151 (CJAMS Candidacy Determination, v3 25m48s–28m44s): the Prevention Services
 * Eligibility question and the Traditional Eligibility Definition; an explicit Yes/No
 * determination; the date defaulting to the plan start; several criteria; EBP Referral Made? Yes/No,
 * EBP Utilization? when Yes and its Reason when not utilized (casework.candidacy-required on the
 * server); the Family First attestation; the child's ID; and the History of determinations.
 * Increment 236 (out-of-home spec part B, B12): the grid ID / Child Name / Determination* / Candidacy
 * Determination Criteria* / EBP Referral Made?* / Reason, the CANS banner, Eligibility and Date of
 * Eligibility per child, and the Reason "Youth Not Eligibility based on Age" set from the age
 * (casework.candidacy-age-reason on the server).
 */
@Component({
  selector: 'ccwis-plan-candidacy',
  imports: [FormsModule, AlertComponent, CandidacyHistoryComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './plan-candidacy.component.html',
  styles: `
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem 1rem;
      align-items: flex-end;
    }
    .plain {
      border: 0;
      padding: 0;
      margin: 0;
    }
    .head {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 1rem;
    }
    .wrap {
      overflow-x: auto;
    }
    .grid {
      width: 100%;
      border-collapse: collapse;
    }
    .grid th,
    .grid td {
      text-align: left;
      vertical-align: top;
      padding: 0.4rem 0.5rem;
      border-bottom: 1px solid var(--border);
    }
    .grid tr:has(+ .more) td,
    .grid tr:has(+ .more) th {
      border-bottom: 0;
    }
    .block,
    .below {
      display: block;
    }
    .below {
      margin-top: 0.25rem;
    }
    .ff {
      font-style: italic;
    }
  `,
})
export class PlanCandidacyComponent {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly case = input.required<ServiceCaseView>();
  readonly editable = input(false);
  readonly changed = output<string>();

  protected readonly text = CANDIDACY_TEXT;
  protected readonly busy = signal(false);
  protected readonly problem = signal('');
  protected readonly showHistory = signal(false);
  protected readonly date = shortDate;
  /** Increment 214 (Q8): the sequence Person ID. */
  protected readonly personId = personIdOf;
  protected readonly name = personName;
  private cands: Record<string, CandidacyDraft> = {};

  /**
   * Demo validation of video 15 (OOH-38): candidacy is for children still at home, so children with
   * an approved removal in care (or an exit requested) are listed below the grid instead.
   */
  protected readonly inCare = computed(() => {
    const placed = new Set(
      (this.case().removals ?? [])
        .filter((r) => r.status === 'in-care' || r.status === 'exit-requested')
        .map((r) => r.childPersonId),
    );
    return this.case().members.filter((m) => m.roles.includes('child') && placed.has(m.personId));
  });
  protected readonly children = computed(() => {
    const placed = new Set(this.inCare().map((m) => m.personId));
    return this.case().members.filter((m) => m.roles.includes('child') && !placed.has(m.personId));
  });

  constructor() {
    void this.codes.load('candidacy-track', 'candidacy-criterion', 'ebp-utilization', 'ebp-reason');
  }

  protected saved(personId: string): Candidacy | undefined {
    return (this.case().plan?.candidacies ?? []).find((c) => c.childPersonId === personId);
  }

  protected criteriaText(s: Candidacy): string {
    return s.criteria.map((k) => this.codes.label('candidacy-criterion', k)).join(', ');
  }

  protected cand(personId: string): CandidacyDraft {
    const s = this.saved(personId);
    const yesNo = (v: boolean | undefined) => (v === undefined ? '' : v ? 'yes' : 'no');
    return (this.cands[personId] ??= {
      track: s?.track ?? '',
      candidate: yesNo(s?.candidate),
      determinedOn: s?.determinedOn ?? this.case().plan?.startOn ?? agencyToday(),
      criteria: Object.fromEntries((s?.criteria ?? []).map((k) => [k, true])),
      ebpReferral: yesNo(s?.ebpReferral),
      ebpUtilization: s?.ebpUtilization ?? '',
      ebpReason: s?.ebpReason ?? '',
      familyFirstAttested: s?.familyFirstAttested ?? false,
    });
  }

  /** Increment 236: the reason the server sets from the child's age, when one applies. */
  protected autoReason(personId: string): string {
    return this.case().plan?.ageReasons?.[personId] ?? '';
  }

  protected ready(c: CandidacyDraft): boolean {
    return Boolean(c.track && c.candidate && c.determinedOn && c.ebpReferral);
  }

  protected saveCandidacy(personId: string): Promise<void> {
    const c = this.cand(personId);
    const referral = c.ebpReferral === 'yes';
    return this.run(
      () =>
        this.api.caseworkPut(
          `plans/${this.case().plan!.id}/candidacy/${personId}`,
          {
            track: c.track,
            candidate: c.candidate === 'yes',
            determinedOn: c.determinedOn,
            criteria: Object.keys(c.criteria).filter((k) => c.criteria[k]),
            ebpReferral: referral,
            ...(referral && c.ebpUtilization ? { ebpUtilization: c.ebpUtilization } : {}),
            ...(referral && c.ebpUtilization === 'not-utilized' && c.ebpReason
              ? { ebpReason: c.ebpReason }
              : {}),
            familyFirstAttested: c.familyFirstAttested,
          },
          // Increment 132 (F4 phase 1): the child's candidacy version, sent as If-Match.
          this.saved(personId)?.version ?? 0,
        ),
      'Candidacy saved.',
    );
  }

  private async run(work: () => Promise<unknown>, message: string): Promise<void> {
    this.busy.set(true);
    this.problem.set('');
    try {
      await work();
      this.cands = {};
      this.changed.emit(message);
    } catch (err) {
      const p = toProblem(err);
      this.problem.set([p.message, ...p.details.map((x) => x.message)].join(' '));
    } finally {
      this.busy.set(false);
    }
  }
}
