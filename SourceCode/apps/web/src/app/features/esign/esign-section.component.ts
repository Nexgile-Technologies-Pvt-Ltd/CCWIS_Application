import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  type OnInit,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  AlertComponent,
  IconComponent,
  shortDateTime,
  SignaturePadComponent,
  StatusChipComponent,
} from '@ccwis/design/angular';
import { CcwisApi, type ServiceCaseView } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels, personName, statusOf } from '../../shared/labels';
import { DocumentUploadDialogComponent } from '../../shared/document-upload-dialog.component';

export interface CaseDocument {
  id: string;
  title: string;
  categoryKey: string;
  contentType: string;
  scanStatus: string;
  completed: boolean;
}
export interface Signer {
  id: string;
  position: number;
  role: string;
  name: string;
  delivery: string;
  status: string;
  method: string | null;
  drawn: boolean;
  identityCheck: string | null;
  signedAt: string | null;
}
export interface Envelope {
  id: string;
  title: string;
  documentId: string;
  childPersonId: string;
  status: string;
  sentAt: string | null;
  executedAt: string | null;
  voidReason: string | null;
  signers: Signer[];
}
interface EsignView {
  canWork: boolean;
  methods: string[];
  envelopes: Envelope[];
}

export const ENVELOPE_STATUS: Record<string, string> = {
  draft: 'Being prepared',
  'out-for-signature': 'Out for signature',
  signed: 'Signed; waiting for the supervisor',
  executed: 'Executed',
  voided: 'Voided',
};
const SCAN: Record<string, string> = {
  pending: 'Upload not finished or not scanned',
  clean: 'Ready',
  infected: 'Refused: a virus was found',
  failed: 'Refused: the scan failed',
};

/**
 * Documents and signatures on a case (increment 70; D-1, D-3): upload a document (completed, hashed
 * and scanned by the server), prepare an envelope for one child, send it, capture each in-person
 * signature in order (typed, or drawn with the typed name), and follow it to the supervisor.
 */
@Component({
  selector: 'ccwis-esign-section',
  imports: [
    IconComponent,
    FormsModule,
    RouterLink,
    AlertComponent,
    StatusChipComponent,
    SignaturePadComponent,
    DocumentUploadDialogComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './esign-section.component.html',
  styleUrl: '../casework/removals-section.component.css',
})
export class EsignSectionComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly case = input.required<ServiceCaseView>();
  readonly changed = output<string>();

  protected readonly documents = signal<CaseDocument[]>([]);
  protected readonly view = signal<EsignView | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly when = shortDateTime;
  protected readonly statusOf = statusOf;
  protected readonly label = (s: string) => ENVELOPE_STATUS[s] ?? s;
  protected readonly scan = (s: string) => SCAN[s] ?? s;
  protected readonly canWork = computed(() => Boolean(this.view()?.canWork) && this.case().status === 'open');
  protected readonly children = computed(() => this.case().members.filter((m) => m.roles.includes('child')));
  protected readonly ready = computed(() =>
    this.documents().filter((d) => d.completed && d.scanStatus === 'clean'),
  );

  /** Increment 141: what can be prepared for signature. */
  protected readonly signable = ['application/pdf', 'image/jpeg', 'image/png'];
  protected draft = this.emptyDraft();
  protected capture: Record<
    string,
    {
      method: 'typed' | 'drawn';
      typedName: string;
      identityCheck: string;
      attested: boolean;
      drawnImage: string | null;
    }
  > = {};
  protected voidReason: Record<string, string> = {};

  private emptyDraft() {
    return {
      documentId: '',
      childPersonId: '',
      title: '',
      signers: [{ role: '', name: '', delivery: 'in-person' }],
    };
  }

  async ngOnInit(): Promise<void> {
    try {
      await this.codes.load(
        'document-category',
        'signer-role',
        'signature-delivery',
        'signature-identity-check',
      );
    } catch (err) {
      this.problem.set(toProblem(err));
    }
    await this.load();
  }

  private async load(): Promise<void> {
    try {
      const id = this.case().id;
      this.documents.set(
        await this.api.documentsGet<CaseDocument[]>(`?subjectType=casework.service-case&subjectId=${id}`),
      );
      this.view.set(await this.api.esignGet<EsignView>(`cases/${id}/envelopes`));
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected name(personId: string): string {
    return personName(this.case().members.find((m) => m.personId === personId)?.person);
  }

  protected docTitle(id: string): string {
    return this.documents().find((d) => d.id === id)?.title ?? 'Document';
  }

  /** The current signer: the first who has not signed. */
  protected next(env: Envelope): Signer | undefined {
    return env.signers.find((s) => s.status === 'pending');
  }

  protected captureFor(env: Envelope) {
    return (this.capture[env.id] ??= {
      method: 'typed',
      typedName: '',
      identityCheck: '',
      attested: false,
      drawnImage: null,
    });
  }

  protected addSigner(): void {
    this.draft.signers = [...this.draft.signers, { role: '', name: '', delivery: 'in-person' }];
  }

  protected removeSigner(i: number): void {
    this.draft.signers = this.draft.signers.filter((_, j) => j !== i);
  }

  protected draftReady(): boolean {
    const d = this.draft;
    return (
      Boolean(d.documentId && d.childPersonId && d.title.trim().length >= 3) &&
      d.signers.length > 0 &&
      d.signers.every((s) => s.role && s.name.trim().length >= 2 && s.delivery)
    );
  }

  /** The upload dialog stored and checked a file: reload the documents. */
  protected uploaded = () => this.run(async () => 'Document uploaded and checked.');

  protected prepare = () =>
    this.run(async () => {
      await this.api.esignPost(`cases/${this.case().id}/envelopes`, this.draft);
      this.draft = this.emptyDraft();
      return 'Envelope prepared.';
    });

  protected send = (env: Envelope) =>
    this.run(async () => {
      await this.api.esignPost(`envelopes/${env.id}/transitions/send`);
      return 'Envelope sent for signature.';
    });

  protected sign = (env: Envelope, signer: Signer) =>
    this.run(async () => {
      const c = this.captureFor(env);
      await this.api.esignPost(`envelopes/${env.id}/signers/${signer.id}/sign`, {
        method: c.method,
        typedName: c.typedName,
        identityCheck: c.identityCheck,
        attested: c.attested,
        ...(c.method === 'drawn' && c.drawnImage ? { drawnImage: c.drawnImage } : {}),
      });
      delete this.capture[env.id];
      return `${signer.name} signed.`;
    });

  protected voidEnvelope = (env: Envelope) =>
    this.run(async () => {
      await this.api.esignPost(`envelopes/${env.id}/transitions/void`, {
        reason: this.voidReason[env.id] ?? '',
      });
      delete this.voidReason[env.id];
      return 'Envelope voided.';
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
