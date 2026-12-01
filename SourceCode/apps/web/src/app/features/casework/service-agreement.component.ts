import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  computed,
  effect,
  inject,
  input,
  type OnInit,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IconComponent, shortDate } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { agencyToday } from '../../core/session/session.service';
import type { ServiceAgreementView, ServiceCaseView } from '../../core/api/casework-types';
import { problemText, toProblem } from '../../core/api/api';
import { personName } from '../../shared/labels';
import {
  agreementAsText,
  agreementStatus,
  downloadText,
  headOfHousehold,
  namesOf,
} from './service-agreement-text';

/**
 * The service agreement (increment 93; CJAMS Service Agreement tab). Increment 156 (v3 35m40s–37m20s):
 * - the grid AGREEMENT DATE, SIGN OBTAINED, APPROVAL STATUS, APPROVED DATE, ACTION (view, edit while
 *   a draft or returned, download) over every agreement of the case;
 * - ADD AGREEMENT opens the form: Agreement date*, Signature Obtained + Signed Date, Participant:
 *   Family Member* and Collateral (persons of the case's Collateral group), "Why family came to the
 *   attention of the agency*", Head of household and Worker (read-only), Select Case Associate,
 *   Select Supervisor* (the case supervisor by default), CANCEL / SEND FOR APPROVAL. The product
 *   keeps "Save as draft".
 */
@Component({
  selector: 'ccwis-service-agreement',
  imports: [IconComponent, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './service-agreement.component.html',
  styles: `
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem 1rem;
      align-items: flex-end;
    }
    .pre {
      white-space: pre-wrap;
    }
    .wrap {
      overflow-x: auto;
    }
    table {
      width: 100%;
      border-collapse: collapse;
    }
    th,
    td {
      text-align: left;
      padding: 0.4rem 0.5rem;
      border-bottom: 1px solid var(--border);
      vertical-align: top;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem;
    }
  `,
})
export class ServiceAgreementComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly cdr = inject(ChangeDetectorRef);
  readonly case = input.required<ServiceCaseView>();
  readonly editable = input(false);
  readonly supervisors = input<readonly { id: string; displayName: string }[]>([]);
  readonly changed = output<string>();

  protected readonly busy = signal(false);
  protected readonly problem = signal('');
  protected readonly date = shortDate;
  protected readonly name = personName;
  protected readonly status = agreementStatus;
  protected readonly names = namesOf;
  protected readonly hoh = computed(() => headOfHousehold(this.case()));
  /** The agreement shown read-only (the eye action). */
  protected readonly viewing = signal<ServiceAgreementView | null>(null);
  /** The form: null closed, 'new' a new agreement, else the draft's id. */
  protected readonly editing = signal<string | null>(null);
  protected readonly staff = signal<{ id: string; displayName: string }[]>([]);
  private readonly collateralRoles = signal<readonly string[]>([]);

  protected readonly rows = computed(() => this.case().agreements ?? []);
  protected readonly latest = computed(() => this.case().agreement ?? null);
  /** A new agreement can start when there is none, or the last one is approved. */
  protected readonly canAdd = computed(
    () => this.editable() && (!this.latest() || this.latest()?.status === 'approved'),
  );
  private readonly isCollateral = (roles: readonly string[]) =>
    roles.some((r) => this.collateralRoles().includes(r));
  protected readonly familyOptions = computed(() =>
    this.case().members.filter((m) => !this.isCollateral(m.roles)),
  );
  protected readonly collateralOptions = computed(() =>
    this.case().members.filter((m) => this.isCollateral(m.roles)),
  );

  protected draft = this.blank();

  constructor() {
    // Increment 182 (as 181 for closure): the supervisor list can arrive after ADD AGREEMENT was
    // clicked; the case supervisor is then chosen, unless the worker already chose one.
    effect(() => {
      const supervisor = this.defaultSupervisor();
      if (this.editing() !== null && supervisor && !this.draft.supervisorId) {
        this.draft = { ...this.draft, supervisorId: supervisor };
        this.cdr.markForCheck();
      }
    });
  }

  async ngOnInit(): Promise<void> {
    const [staff, settings] = await Promise.all([
      this.api.users('casework.case.use').catch(() => []),
      this.api.programAssignmentSettings().catch(() => ({ collateralRoles: [] as string[] })),
    ]);
    this.staff.set(staff.map((u) => ({ id: u.id, displayName: u.displayName })));
    this.collateralRoles.set(settings.collateralRoles);
  }

  private blank() {
    return {
      agreementOn: agencyToday(),
      signatureObtained: false,
      signedOn: '',
      members: {} as Record<string, boolean>,
      collaterals: {} as Record<string, boolean>,
      reason: '',
      caseAssociateId: '',
      supervisorId: '',
    };
  }

  private defaultSupervisor(): string {
    const id = this.case().supervisor.id;
    return this.supervisors().some((s) => s.id === id) ? id : '';
  }

  protected add(): void {
    this.draft = { ...this.blank(), supervisorId: this.defaultSupervisor() };
    this.viewing.set(null);
    this.editing.set('new');
  }

  protected edit(a: ServiceAgreementView): void {
    const set = (ids: readonly string[] | undefined) =>
      Object.fromEntries((ids ?? []).map((id) => [id, true]));
    this.draft = {
      agreementOn: a.agreementOn,
      signatureObtained: a.signatureObtained,
      signedOn: a.signedOn ?? '',
      members: set(a.familyMemberIds),
      collaterals: set(a.collateralIds),
      reason: a.reason,
      caseAssociateId: a.caseAssociateId ?? '',
      supervisorId: this.defaultSupervisor(),
    };
    this.viewing.set(null);
    this.editing.set(a.id);
  }

  protected view(a: ServiceAgreementView): void {
    this.editing.set(null);
    this.viewing.set(this.viewing()?.id === a.id ? null : a);
  }

  protected download(a: ServiceAgreementView): void {
    downloadText(
      `service-agreement-${this.case().caseNumber}-${a.agreementOn}.txt`,
      agreementAsText(this.case(), a),
    );
  }

  protected cancel(): void {
    this.editing.set(null);
    this.problem.set('');
  }

  private body() {
    const d = this.draft;
    const chosen = (r: Record<string, boolean>) => Object.keys(r).filter((k) => r[k]);
    return {
      agreementOn: d.agreementOn,
      signatureObtained: d.signatureObtained,
      ...(d.signatureObtained && d.signedOn ? { signedOn: d.signedOn } : {}),
      familyMemberIds: chosen(d.members),
      collateralIds: chosen(d.collaterals),
      caseAssociateId: d.caseAssociateId || null,
      reason: d.reason.trim(),
    };
  }

  /** The upsert's If-Match: the latest agreement's version (0 when there is none; increment 142). */
  private version(): number {
    return this.latest()?.version ?? 0;
  }

  protected save(): Promise<void> {
    return this.run(async () => {
      await this.api.caseworkPut(`cases/${this.case().id}/agreement`, this.body(), this.version());
    }, 'Agreement saved.');
  }

  /** CJAMS SEND FOR APPROVAL: save, then send to the chosen supervisor, in one step. */
  protected send(): Promise<void> {
    return this.run(async () => {
      await this.api.caseworkPut(`cases/${this.case().id}/agreement`, this.body(), this.version());
      await this.api.casework(`cases/${this.case().id}/agreement/submit`, {
        ...(this.draft.supervisorId ? { supervisorId: this.draft.supervisorId } : {}),
      });
    }, 'Agreement sent for approval.');
  }

  private async run(work: () => Promise<unknown>, message: string): Promise<void> {
    this.busy.set(true);
    this.problem.set('');
    try {
      await work();
      this.editing.set(null);
      this.changed.emit(message);
    } catch (err) {
      // Increment 181: one sentence per problem (the messages ran together before).
      this.problem.set(problemText(toProblem(err)));
    } finally {
      this.busy.set(false);
    }
  }
}
