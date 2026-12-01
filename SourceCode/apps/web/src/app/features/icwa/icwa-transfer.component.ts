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
import { AlertComponent, IconComponent, shortDate, StatusChipComponent } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { agencyToday } from '../../core/session/session.service';
import { CodeLabels } from '../../shared/labels';

/** A transfer of jurisdiction request as the API returns it (increment 22). */
interface TransferView {
  id: string;
  version: number;
  caseId: string;
  tribe: string;
  requestedBy: string;
  requestedOn: string;
  objectedBy: string | null;
  objection: string | null;
  findingsOn: string | null;
  findingsHearingId: string | null;
  goodCauseToDeny: boolean | null;
  goodCauseReason: string | null;
  requestMethod: string | null;
  findingsNote: string | null;
  status: string;
  outcome: string | null;
  outcomeOn: string | null;
  note: string | null;
}

/**
 * Transfer of jurisdiction to tribal court for one child (25 CFR 23.115–23.119; increment 22): the
 * request, objections and the court's findings, then the outcome.
 */
@Component({
  selector: 'ccwis-icwa-transfer',
  imports: [IconComponent, FormsModule, AlertComponent, StatusChipComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './icwa-transfer.component.html',
  styleUrl: './icwa.css',
})
export class IcwaTransferComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly childId = input.required<string>();
  readonly caseId = input.required<string>();
  readonly canWork = input(false);
  /** Held hearings of the child's petitions, for linking the court's findings. */
  readonly hearings = input<{ id: string; label: string }[]>([]);
  readonly changed = output<string>();

  protected readonly transfers = signal<TransferView[]>([]);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly date = shortDate;
  protected request = { tribe: '', requestedBy: '', requestMethod: '', requestedOn: agencyToday(), note: '' };
  protected findings: Record<
    string,
    {
      findingsOn: string;
      hearingId: string;
      goodCause: string;
      goodCauseReason: string;
      objectedBy: string;
      objection: string;
      note: string;
    }
  > = {};
  protected outcomes: Record<string, { outcome: string; outcomeOn: string }> = {};

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  protected async load(): Promise<void> {
    try {
      const all = await this.api.icwaGet<TransferView[]>(`children/${this.childId()}/transfers`);
      this.transfers.set(all.filter((t) => t.caseId === this.caseId()));
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected open(): boolean {
    return this.transfers().some((t) => t.status !== 'decided');
  }

  protected findingsFor(t: TransferView) {
    return (this.findings[t.id] ??= {
      findingsOn: t.findingsOn ?? agencyToday(),
      hearingId: t.findingsHearingId ?? '',
      goodCause: t.goodCauseToDeny === null ? '' : String(t.goodCauseToDeny),
      goodCauseReason: t.goodCauseReason ?? '',
      objectedBy: t.objectedBy ?? '',
      objection: t.objection ?? '',
      note: t.findingsNote ?? '',
    });
  }

  protected outcomeFor(t: TransferView) {
    return (this.outcomes[t.id] ??= { outcome: '', outcomeOn: agencyToday() });
  }

  protected submitRequest = () =>
    this.run(async () => {
      const r = this.request;
      await this.api.icwaPost(`children/${this.childId()}/transfers`, {
        caseId: this.caseId(),
        tribe: r.tribe,
        requestedBy: r.requestedBy,
        requestedOn: r.requestedOn,
        ...(r.requestMethod ? { requestMethod: r.requestMethod } : {}),
        ...(r.note.trim() ? { note: r.note } : {}),
      });
      this.request = { tribe: '', requestedBy: '', requestMethod: '', requestedOn: agencyToday(), note: '' };
      return 'Transfer request recorded.';
    });

  protected saveFindings = (t: TransferView) =>
    this.run(async () => {
      const f = this.findingsFor(t);
      await this.api.icwaPut(
        `transfers/${t.id}/findings`,
        {
          findingsOn: f.findingsOn,
          goodCauseToDeny: f.goodCause === 'true',
          ...(f.goodCause === 'true' && f.goodCauseReason ? { goodCauseReason: f.goodCauseReason } : {}),
          ...(f.hearingId ? { hearingId: f.hearingId } : {}),
          ...(f.objectedBy.trim() ? { objectedBy: f.objectedBy } : {}),
          ...(f.objection.trim() ? { objection: f.objection } : {}),
          ...(f.note.trim() ? { note: f.note } : {}),
        },
        t.version,
      );
      delete this.findings[t.id];
      return 'Court findings recorded.';
    });

  protected decide = (t: TransferView) =>
    this.run(async () => {
      await this.api.icwaPost(`transfers/${t.id}/outcome`, { ...this.outcomeFor(t) });
      delete this.outcomes[t.id];
      return 'Transfer outcome recorded.';
    });

  private async run(work: () => Promise<string>): Promise<void> {
    this.problem.set(null);
    this.busy.set(true);
    try {
      const message = await work();
      await this.load();
      this.changed.emit(message);
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
