import {
  ChangeDetectionStrategy,
  Component,
  computed,
  type ElementRef,
  inject,
  input,
  type OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { FormDefinition, FormResponse } from '@ccwis/engine-forms';
import {
  AlertComponent,
  FormRendererComponent,
  IconComponent,
  shortDate,
  shortDateTime,
  SignaturePadComponent,
} from '@ccwis/design/angular';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CcwisApi } from '../../core/api/ccwis-api';
import type { GapGuardian, GapSigner } from '../../core/api/guardianship-types';
import { agencyToday, SessionService } from '../../core/session/session.service';
import { DocumentsPanelComponent } from '../../shared/documents-panel.component';
import { CodeLabels, formCodeTables } from '../../shared/labels';
import type { GapStepComponent, GapStepContext } from './guardianship-steps';
import { ProviderSearchComponent } from './provider-search.component';

const FORM = 'casework.gap-application';
/** GAP1-24, GAP1-29: the approval status in the video's words (a return is "Denied"). */
export const GAP_APPROVAL_STATUS: Readonly<Record<string, string>> = {
  none: 'Not sent',
  submitted: 'Review',
  pending: 'Review',
  returned: 'Denied',
  approved: 'Approved',
  cancelled: 'Cancelled',
};
const SIGNERS: readonly { key: GapSigner; label: string; required: boolean }[] = [
  { key: 'primary', label: 'Primary guardian signature', required: true },
  { key: 'secondary', label: 'Guardian two signature', required: false },
  { key: 'director', label: 'Director or designee signature', required: true },
];

/**
 * Increment 269 (GAP1-18…1-24, 1-28, 1-29, 1-32, 1-44, 1-46; GAP2-5): the Application step.
 * - the guardians' identity (provider ID, address with county, name, date of birth, SSN's last four
 *   with an audited reveal), filled in from the current placement when its structure allows
 *   guardianship assistance, else chosen with Search provider (the placement's provider search);
 * - the configurable form (relationships, successor, the 17 acknowledgements, planning meeting, right
 *   to appeal, acknowledgement, applicant boxes, signature dates), saved complete or as a draft;
 * - the three signatures, typed or drawn (D-1), with the saved drawing shown to everyone (fixes D4);
 * - the documents panel, open once the application was sent (GAP1-22); print; send for approval;
 * - the approval history (Review / Approved / Denied with the reason) and, for the supervisor the
 *   request went to, Approved / Denied and Submit.
 */
@Component({
  selector: 'ccwis-gap-application-step',
  imports: [
    FormsModule,
    AlertComponent,
    FormRendererComponent,
    IconComponent,
    SignaturePadComponent,
    DocumentsPanelComponent,
    ProviderSearchComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './gap-application-step.component.html',
  styleUrl: './gap-application-step.component.css',
})
export class GapApplicationStepComponent implements GapStepComponent, OnInit {
  private readonly api = inject(CcwisApi);
  private readonly session = inject(SessionService);
  protected readonly codes = inject(CodeLabels);
  readonly context = input.required<GapStepContext>();
  private readonly searchDialog = viewChild<ElementRef<HTMLDialogElement>>('search');

  protected readonly form = signal<FormDefinition | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly revealed = signal<Partial<Record<'primary' | 'secondary', string>>>({});
  protected readonly searchFor = signal<'primary' | 'secondary'>('primary');
  protected readonly date = shortDate;
  protected readonly when = shortDateTime;
  protected readonly approvalLabel = (s: string) => GAP_APPROVAL_STATUS[s] ?? s;
  protected readonly signers = SIGNERS;
  protected readonly defaults: FormResponse = { primarySignedOn: agencyToday() };
  protected capture: Partial<
    Record<GapSigner, { method: 'typed' | 'drawn'; typedName: string; drawnImage: string | null }>
  > = {};
  protected verdict: 'approve' | 'return' | '' = '';
  protected verdictNote = '';

  protected readonly g = computed(() => this.context().guardianship);
  protected readonly info = computed(() => this.g().applicationInfo ?? null);
  protected readonly answers = computed(() => this.g().documents?.application.answers ?? null);
  protected readonly status = computed(() => this.g().documents?.application.status ?? 'none');
  /** The worker may change the application: the step is open and it is not with the supervisor. */
  protected readonly editable = computed(
    () => this.context().editable && !['submitted', 'approved'].includes(this.status()),
  );
  protected readonly canSend = computed(
    () => this.editable() && Boolean(this.answers()) && ['none', 'returned'].includes(this.status()),
  );
  /** The supervisor reviewing it decides here (never their own request; the server checks too). */
  protected readonly canDecide = computed(() => {
    const p = this.info()?.pending;
    const me = this.session.session()?.userId;
    return (
      !!p &&
      p.submittedBy !== me &&
      this.session.can('workflow.approval.decide', 'use') &&
      this.session.can('casework.case.approve', 'use')
    );
  });
  protected readonly guardians = computed(() => {
    const id = this.info()?.identity;
    return [
      { key: 'primary' as const, heading: 'Primary guardian', g: id?.primary ?? null },
      { key: 'secondary' as const, heading: 'Secondary guardian', g: id?.secondary ?? null },
    ];
  });
  protected readonly shownSigners = computed(() =>
    SIGNERS.filter((s) => s.key !== 'secondary' || !!this.info()?.identity.secondary),
  );
  protected readonly canReveal = computed(() => this.session.can('person.sensitive.read', 'read'));

  async ngOnInit(): Promise<void> {
    try {
      const form = await this.api.form(FORM);
      await this.codes.load(...formCodeTables(form.definition), 'placement-structure');
      this.form.set(form.definition);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected options(form: FormDefinition): Record<string, { key: string; label: string }[]> {
    return Object.fromEntries(formCodeTables(form).map((t) => [t, this.codes.options(t)]));
  }

  protected address(g: GapGuardian): string {
    const county = g.county ? ` (County: ${g.county})` : '';
    return g.address ? `${g.address}${county}` : county.trim() || 'Not sent by the provider';
  }

  protected structureLabel(): string {
    const s = this.info()?.identity.placement?.structure;
    return s ? this.codes.label('placement-structure', s) : 'no placement structure';
  }

  protected captureFor(signer: GapSigner) {
    return (this.capture[signer] ??= {
      method: 'drawn',
      typedName:
        signer === 'director'
          ? ''
          : (this.info()?.identity[signer === 'primary' ? 'primary' : 'secondary']?.name ?? ''),
      drawnImage: null,
    });
  }

  protected openSearch(target: 'primary' | 'secondary'): void {
    this.searchFor.set(target);
    this.searchDialog()?.nativeElement.showModal();
  }

  protected closeSearch(): void {
    this.searchDialog()?.nativeElement.close();
  }

  protected chosen = (e: { providerId: string }) =>
    this.run(async () => {
      const current = this.info()?.identity;
      const body =
        this.searchFor() === 'primary'
          ? { primaryProviderId: e.providerId, secondaryProviderId: null }
          : {
              primaryProviderId: current?.primary?.providerRefId ?? e.providerId,
              secondaryProviderId: e.providerId,
            };
      await this.api.caseworkPut(
        `guardianships/${this.g().id}/application/guardians`,
        body,
        this.g().version,
      );
      this.closeSearch();
      return 'Guardian provider chosen.';
    });

  protected save = (answers: FormResponse, draft: boolean) =>
    this.run(async () => {
      await this.api.caseworkPut(
        `guardianships/${this.g().id}/application`,
        { answers, draft },
        this.g().version,
      );
      return draft ? 'Application saved as a draft.' : 'Application saved.';
    });

  protected sign = (signer: GapSigner) =>
    this.run(async () => {
      const c = this.captureFor(signer);
      await this.api.caseworkPut(
        `guardianships/${this.g().id}/application/signatures/${signer}`,
        {
          method: c.method,
          typedName: c.typedName,
          ...(c.method === 'drawn' && c.drawnImage ? { drawnImage: c.drawnImage } : {}),
        },
        this.g().version,
      );
      delete this.capture[signer];
      return 'Signature saved.';
    });

  protected clearSignature = (signer: GapSigner) =>
    this.run(async () => {
      await this.api.caseworkDelete(
        `guardianships/${this.g().id}/application/signatures/${signer}`,
        this.g().version,
      );
      return 'Signature removed.';
    });

  protected reveal = (position: 'primary' | 'secondary') =>
    this.run(async () => {
      const r = await this.api.casework<{ value: string }>(
        `guardianships/${this.g().id}/guardians/${position}/ssn`,
      );
      this.revealed.update((v) => ({ ...v, [position]: r.value }));
      return '';
    });

  protected submit = () =>
    this.run(async () => {
      await this.api.casework(`guardianships/${this.g().id}/application/submit`);
      return 'Application sent to the supervisor for approval.';
    });

  protected decide = () =>
    this.run(async () => {
      const p = this.info()?.pending;
      if (!p || !this.verdict) return '';
      await this.api.decideApproval(p, this.verdict, this.verdictNote.trim() || undefined);
      const approved = this.verdict === 'approve';
      this.verdict = '';
      this.verdictNote = '';
      return approved ? 'Application approved.' : 'Application denied. It goes back to the worker.';
    });

  protected print(): void {
    window.print();
  }

  private async run(work: () => Promise<string>): Promise<void> {
    this.problem.set(null);
    this.busy.set(true);
    try {
      const message = await work();
      if (message) await this.context().reload(message);
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
