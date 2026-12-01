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
import {
  AlertComponent,
  ChecklistComponent,
  IconComponent,
  shortDate,
  StatusChipComponent,
} from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { agencyToday } from '../../core/session/session.service';
import { CodeLabels } from '../../shared/labels';
import type { IcwaView } from '../../core/api/icwa-types';

/** `YYYY-MM-DD` today in the agency's time zone. */
const today = (): string => agencyToday();

const STATUS: Record<string, string> = {
  provisional: 'Provisional',
  submitted: 'Waiting for the supervisor',
  returned: 'Returned for changes',
  confirmed: 'Confirmed',
  superseded: 'Replaced',
};

/**
 * ICWA for one child (25 CFR 23; increment 16): inquiry answers, tribal affiliation, the
 * determination and notices for hearings, with receipts and tribal responses.
 */
@Component({
  selector: 'ccwis-icwa-child',
  imports: [FormsModule, AlertComponent, ChecklistComponent, IconComponent, StatusChipComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './icwa-child.component.html',
  styleUrl: './icwa.css',
})
export class IcwaChildComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly childId = input.required<string>();
  readonly childName = input.required<string>();
  readonly caseId = input.required<string>();
  readonly canWork = input(false);
  readonly hearings = input<{ id: string; label: string; on: string }[]>([]);
  readonly changed = output<string>();

  protected readonly v = signal<IcwaView | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly open = signal<string | null>(null);
  protected readonly date = shortDate;
  protected readonly status = (s: string) => STATUS[s] ?? s;

  protected inquiry = { askedOn: today(), respondent: '', respondentName: '', response: '', tribe: '' };
  protected affiliation = { tribe: '', status: '', source: '', effectiveOn: today(), reason: '' };
  protected determination = {
    applies: true,
    tribe: '',
    basis: '',
    determinedOn: today(),
    retroactiveReview: false,
  };
  protected notice = { hearingId: '', hearingOn: today() };
  protected sending: Record<string, { sentOn: string; method: string }> = {};
  protected recipient: Record<string, { receivedOn: string; response: string; respondedOn: string }> = {};

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  protected async load(): Promise<void> {
    try {
      this.v.set(await this.api.icwa(this.childId()));
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected sendFor(id: string) {
    return (this.sending[id] ??= { sentOn: today(), method: '' });
  }
  protected recipientFor(r: {
    id: string;
    receivedOn: string | null;
    response: string | null;
    respondedOn: string | null;
  }) {
    return (this.recipient[r.id] ??= {
      receivedOn: r.receivedOn ?? '',
      response: r.response ?? '',
      respondedOn: r.respondedOn ?? '',
    });
  }

  protected chooseHearing(id: string): void {
    this.notice.hearingId = id;
    const h = this.hearings().find((x) => x.id === id);
    if (h) this.notice.hearingOn = h.on;
  }

  protected addInquiry = () =>
    this.run(
      `children/${this.childId()}/inquiries`,
      {
        caseId: this.caseId(),
        askedOn: this.inquiry.askedOn,
        respondent: this.inquiry.respondent,
        response: this.inquiry.response,
        ...(this.inquiry.respondentName.trim() ? { respondentName: this.inquiry.respondentName } : {}),
        ...(this.inquiry.tribe ? { tribesNamed: [this.inquiry.tribe] } : {}),
      },
      'Inquiry recorded.',
    );
  protected addAffiliation = () =>
    this.run(
      `children/${this.childId()}/affiliations`,
      {
        tribe: this.affiliation.tribe,
        status: this.affiliation.status,
        source: this.affiliation.source,
        effectiveOn: this.affiliation.effectiveOn,
        ...(this.affiliation.reason.trim() ? { reason: this.affiliation.reason } : {}),
      },
      'Tribal affiliation recorded.',
    );
  protected determine = () =>
    this.run(
      `children/${this.childId()}/determinations`,
      {
        applies: this.determination.applies,
        basis: this.determination.basis,
        determinedOn: this.determination.determinedOn,
        retroactiveReview: this.determination.retroactiveReview,
        ...(this.determination.tribe ? { tribe: this.determination.tribe } : {}),
      },
      'Provisional determination recorded.',
    );
  protected submit = (id: string) =>
    this.run(`determinations/${id}/transitions/submit`, {}, 'Determination sent to your supervisor.');
  protected prepare = () =>
    this.run(
      `children/${this.childId()}/notices`,
      {
        caseId: this.caseId(),
        hearingOn: this.notice.hearingOn,
        ...(this.notice.hearingId ? { hearingId: this.notice.hearingId } : {}),
      },
      'Notice prepared for every tribe, the BIA and the parents.',
    );
  protected send = (id: string) => this.run(`notices/${id}/send`, this.sendFor(id), 'Notice sent.');
  protected saveRecipient = (id: string) => {
    const r = this.recipient[id];
    const version = this.v()
      ?.notices.flatMap((n) => n.recipients)
      .find((x) => x.id === id)?.version;
    return this.run(
      `recipients/${id}`,
      {
        ...(r?.receivedOn ? { receivedOn: r.receivedOn } : {}),
        ...(r?.response ? { response: r.response } : {}),
        ...(r?.respondedOn ? { respondedOn: r.respondedOn } : {}),
      },
      'Receipt and response saved.',
      true,
      version,
    );
  };

  private async run(
    path: string,
    body: unknown,
    message: string,
    put = false,
    version?: number,
  ): Promise<void> {
    this.problem.set(null);
    this.busy.set(true);
    const form = this.open();
    try {
      if (put) await this.api.icwaPut(path, body, version ?? 0);
      else await this.api.icwaPost(path, body);
      // Close the form that was saved, not one the worker opened meanwhile.
      if (this.open() === form) this.open.set(null);
      await this.load();
      this.changed.emit(message);
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
