import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ChecklistComponent, IconComponent, shortDate } from '@ccwis/design/angular';
import { type FieldDefinition, type FormDefinition, isVisible } from '@ccwis/engine-forms';
import { toProblem } from '../../core/api/api';
import { CcwisApi } from '../../core/api/ccwis-api';
import type {
  AgreementSigner,
  AgreementSignatureInput,
  AgreementTerms,
  SubsidyAgreementRow,
} from '../../core/api/subsidy-agreement-types';
import { CodeLabels } from '../../shared/labels';
import { GapAgreementSignatureComponent } from './gap-agreement-signature.component';

/** The three signers in the video's order (Guardian One, Guardian Two, the director or designee). */
export const AGREEMENT_SIGNERS: readonly {
  key: AgreementSigner;
  label: string;
  date: keyof AgreementTerms;
  required: boolean;
}[] = [
  { key: 'signer1', label: 'Guardian one', date: 'signer1SignedOn', required: true },
  { key: 'signer2', label: 'Guardian two', date: 'signer2SignedOn', required: false },
  { key: 'director', label: 'Agency director or designee', date: 'directorSignedOn', required: true },
];
export const SIGNATURE_MESSAGE = 'Please add a signature.';

/**
 * Increment 274 (GAP1-33…1-36, GAP1-47; defect D2): the guardianship agreement form of the Agreement
 * step. The end date is the child's 18th birthday and the start date the order of custody and
 * guardianship (both from the records, read only); the worker chooses the agreement type, enters the
 * signature dates, signs (drawn or typed), answers the finalization checklist (its questions and
 * conditions from the form `finance.gap-finalization-checklist`), saves, prints and sends it for
 * approval. Every message sits under its field and goes when that field changes.
 */
@Component({
  selector: 'ccwis-gap-agreement-form',
  imports: [FormsModule, ChecklistComponent, IconComponent, GapAgreementSignatureComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './gap-agreement-form.component.html',
  styles: `
    .row {
      display: grid;
      gap: var(--space-3) var(--space-4);
      grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
      justify-content: flex-end;
    }
    .ds-radio-row {
      display: flex;
      gap: var(--space-4);
      flex-wrap: wrap;
    }
    fieldset.q {
      border: 0;
      padding: 0;
      margin: 0;
    }
  `,
})
export class GapAgreementFormComponent {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly caseId = input.required<string>();
  readonly childPersonId = input.required<string>();
  readonly agreement = input<SubsidyAgreementRow | null>(null);
  readonly types = input<readonly string[]>([]);
  readonly checklist = input<FormDefinition | null>(null);
  readonly done = output<string>();
  readonly cancelled = output<void>();

  protected readonly signers = AGREEMENT_SIGNERS;
  protected readonly date = shortDate;
  protected readonly dollars = centsToDollars;
  protected readonly busy = signal(false);
  protected readonly problem = signal('');
  /** Messages by field (`agreementType`, `signatures.signer1`, `checklist.tanf`, …). */
  protected readonly errors = signal<Readonly<Record<string, string>>>({});
  protected m: AgreementTerms = blank();
  private signatures: Partial<Record<AgreementSigner, AgreementSignatureInput>> = {};

  constructor() {
    void this.codes.load('subsidy-agreement-type', 'yes-no', 'yes-no-na');
    effect(() => {
      const a = this.agreement();
      untracked(() => {
        this.m = a ? fromRow(a) : blank();
        this.signatures = {};
        this.errors.set({});
      });
    });
  }

  /** The completion criteria (the submit guards) as checklist lines. */
  protected criteria() {
    return (this.agreement()?.checks ?? []).map((c) => ({ label: c.label, met: c.met, detail: c.detail }));
  }
  protected fields(): readonly FieldDefinition[] {
    return this.checklist()?.sections.flatMap((s) => s.fields) ?? [];
  }
  protected shown(f: FieldDefinition): boolean {
    return isVisible(f, this.m.checklistAnswers);
  }
  protected error(field: string): string | null {
    return this.errors()[field] ?? null;
  }
  /** D2: a message goes as soon as its field changes. */
  protected touched(field: string): void {
    if (!this.errors()[field]) return;
    const { [field]: _gone, ...rest } = this.errors();
    this.errors.set(rest);
  }
  protected answer(key: string, value: string | number | null): void {
    this.m.checklistAnswers = { ...this.m.checklistAnswers, [key]: value };
    this.touched(`checklist.${key}`);
  }
  protected amount(key: string, raw: string): void {
    this.answer(key, dollarsToCents(raw));
  }
  protected signed(signer: AgreementSigner, v: AgreementSignatureInput): void {
    this.signatures = { ...this.signatures, [signer]: v };
    this.touched(`signatures.${signer}`);
  }
  protected signatureOf(signer: AgreementSigner) {
    return this.agreement()?.signatures[signer];
  }

  protected print(): void {
    window.print();
  }

  protected async save(send: boolean): Promise<void> {
    if (send && !this.signaturesPresent()) return;
    this.busy.set(true);
    this.problem.set('');
    try {
      const body = { ...this.m, checklistAnswers: this.visibleAnswers(), signatures: this.signatures };
      const a = this.agreement();
      const saved = a
        ? await this.api.financePut(`subsidy-agreements/${a.id}`, body, a.version)
        : await this.api.financePost(`cases/${this.caseId()}/subsidy-agreements`, {
            childPersonId: this.childPersonId(),
            ...body,
          });
      if (send) {
        const id = (saved as { id: string }).id;
        await this.api.financePost(`subsidy-agreements/${id}/transitions/submit`);
        this.done.emit('Agreement submitted for supervisor approval.');
      } else this.done.emit('Agreement saved.');
    } catch (err) {
      const p = toProblem(err);
      this.errors.set(Object.fromEntries(p.details.map((d) => [d.field ?? '', d.message])));
      this.problem.set(p.details.length ? 'Check the highlighted fields.' : p.message);
    } finally {
      this.busy.set(false);
    }
  }

  /** GAP1-35: the two required pads say so before anything is sent. */
  private signaturesPresent(): boolean {
    const missing: Record<string, string> = {};
    for (const s of this.signers.filter((x) => x.required)) {
      const now = s.key in this.signatures ? this.signatures[s.key] : this.signatureOf(s.key);
      if (!now) missing[`signatures.${s.key}`] = SIGNATURE_MESSAGE;
    }
    if (!Object.keys(missing).length) return true;
    this.errors.set({ ...this.errors(), ...missing });
    this.problem.set('Check the highlighted fields.');
    return false;
  }

  /** Answers of questions no longer asked are not kept (the checklist's conditions). */
  private visibleAnswers(): AgreementTerms['checklistAnswers'] {
    const out: AgreementTerms['checklistAnswers'] = {};
    for (const f of this.fields())
      if (this.shown(f) && this.m.checklistAnswers[f.key] !== undefined)
        out[f.key] = this.m.checklistAnswers[f.key]!;
    return out;
  }
}

function blank(): AgreementTerms {
  return {
    agreementType: null,
    signer1SignedOn: null,
    signer2SignedOn: null,
    directorSignedOn: null,
    signedDocumentUploaded: false,
    checklistAnswers: {},
  };
}

function fromRow(a: SubsidyAgreementRow): AgreementTerms {
  return {
    agreementType: a.agreementType,
    signer1SignedOn: a.signer1SignedOn,
    signer2SignedOn: a.signer2SignedOn,
    directorSignedOn: a.directorSignedOn,
    signedDocumentUploaded: a.signedDocumentUploaded,
    checklistAnswers: { ...(a.checklistAnswers as AgreementTerms['checklistAnswers']) },
  };
}

/** Cents as the dollars an input shows ("" when none); money stays integer cents. */
export function centsToDollars(value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '';
  return value % 100 === 0 ? String(value / 100) : (value / 100).toFixed(2);
}

/** Typed dollars as integer cents; empty is null; text that is not a number is left for the server. */
export function dollarsToCents(raw: string): number | null {
  if (raw.trim() === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}
