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
import type { FormDefinition, FormResponse } from '@ccwis/engine-forms';
import { FormRendererComponent, shortDate } from '@ccwis/design/angular';
import type { AllegationAppealRow } from '../../core/api/appeal-types';
import { CcwisApi, type CaseView } from '../../core/api/ccwis-api';
import { toProblem } from '../../core/api/api';
import { agencyToday, SessionService } from '../../core/session/session.service';
import { CodeLabels, formCodeTables, personName } from '../../shared/labels';

type Panel = { kind: 'appeal' | 'finalize' | 'expunge'; row: AllegationAppealRow };

/** Options recorded per allegation by court order (the retention action comes from the review). */
const NOT_PER_ALLEGATION = new Set(['do-not-expunge', 'retention-period-ended']);

/**
 * Increment 172 (CJAMS CPS-IR "Appeal and Expungement"; FD01 images 13, 36, 38, 4, 48, 66, 40, 5,
 * 61; S3-IR rows 62–71): the appeal worker's grid per alleged victim / maltreatment type / alleged
 * maltreator — Investigation, Modified and Appealed Findings and the Approval Status — with Appeal
 * (the configured stages, each its own form), Finalize (Final Finding, date, comments; Save or
 * Approve) and Expunge (court-order options, Do not expunge, Manual expungement complete and the
 * two narratives); then closing the appeal with its overall outcome.
 */
@Component({
  selector: 'ccwis-case-appeals',
  imports: [FormsModule, FormRendererComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './case-appeals.component.html',
  styles: `
    .table-wrap {
      overflow-x: auto;
      margin-bottom: 1rem;
    }
    .row-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem;
    }
    .panel {
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 0.75rem;
      margin-bottom: 1rem;
    }
    .stage {
      border: 1px solid var(--border);
      border-radius: var(--radius);
      margin-bottom: 0.5rem;
    }
    .stage > summary {
      padding: 0.5rem 0.75rem;
      font-weight: 600;
      background: var(--bg-alt);
      cursor: pointer;
    }
    .stage-body {
      padding: 0.75rem;
    }
    .options {
      border: 0;
      padding: 0;
      margin: 0 0 0.75rem;
    }
    .options label {
      display: flex;
      gap: 0.4rem;
      align-items: center;
      margin-bottom: 0.25rem;
    }
    .actions {
      display: flex;
      gap: 0.5rem;
      margin-top: 0.5rem;
    }
  `,
})
export class CaseAppealsComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly session = inject(SessionService);
  protected readonly codes = inject(CodeLabels);
  readonly caseView = input.required<CaseView>();
  readonly changed = output<string>();

  protected readonly panel = signal<Panel | null>(null);
  protected readonly forms = signal<Record<string, FormDefinition>>({});
  protected readonly problem = signal('');
  protected readonly busy = signal(false);
  protected readonly date = shortDate;
  protected finalize = { finalFinding: '', finalizedOn: agencyToday(), comment: '' };
  protected expunge = {
    action: '',
    doNotExpunge: false,
    manualExpungementComplete: false,
    lawEnforcementResult: '',
    narrative: '',
  };
  protected closing = { decision: 'upheld', note: '' };

  protected readonly rows = computed(() => this.caseView().appeals?.rows ?? []);
  protected readonly stages = computed(() => this.caseView().appeals?.stages ?? []);
  private readonly isAppealWorker = computed(
    () => this.caseView().appealWorker?.id === this.session.session()?.userId,
  );
  /** Stages and finalization while the appeal is open; court-order expungement until it is closed or after. */
  protected readonly canAppeal = computed(() => this.isAppealWorker() && this.caseView().status === 'appeal');
  protected readonly canExpunge = computed(
    () => this.isAppealWorker() && ['appeal', 'appeal-decided'].includes(this.caseView().status),
  );
  protected readonly courtOptions = computed(() =>
    this.codes.options('expungement-action').filter((o) => !NOT_PER_ALLEGATION.has(o.key)),
  );
  protected readonly formOptions = computed(() => {
    const tables = Object.values(this.forms()).flatMap((f) => formCodeTables(f));
    return Object.fromEntries([...new Set(tables)].map((t) => [t, this.codes.options(t)]));
  });

  async ngOnInit(): Promise<void> {
    await this.codes.load(
      'appeal-stage',
      'appeal-stage-decision',
      'appeal-finalize-status',
      'appeal-decision',
      'expungement-action',
      'finding',
      'maltreatment-type',
    );
  }

  protected who(personId: string | null): string {
    if (!personId) return '—';
    return personName(this.caseView().participants.find((p) => p.personId === personId)?.person);
  }

  protected finding(key: string | null): string {
    return key ? this.codes.label('finding', key) : '';
  }

  protected heading(r: AllegationAppealRow): string {
    return `${this.who(r.victimPersonId)} · ${this.codes.label('maltreatment-type', r.type)} · ${this.who(r.maltreatorPersonId)}`;
  }

  protected stageOf(r: AllegationAppealRow, stage: string) {
    return r.stages.find((s) => s.stage === stage) ?? null;
  }

  protected async open(kind: Panel['kind'], row: AllegationAppealRow): Promise<void> {
    this.problem.set('');
    this.panel.set({ kind, row });
    if (kind === 'finalize')
      this.finalize = {
        finalFinding: row.finalFinding ?? row.finding,
        finalizedOn: row.finalizedOn ?? agencyToday(),
        comment: row.finalizeComment ?? '',
      };
    if (kind === 'expunge')
      this.expunge = {
        action: row.expungementAction ?? '',
        doNotExpunge: row.doNotExpunge,
        manualExpungementComplete: row.manualExpungementComplete,
        lawEnforcementResult: row.lawEnforcementResult ?? '',
        narrative: row.expungementNarrative ?? '',
      };
    if (kind === 'appeal') await this.loadForms();
  }

  private async loadForms(): Promise<void> {
    const missing = this.stages().filter((s) => !this.forms()[s.formKey]);
    try {
      const loaded = await Promise.all(missing.map((s) => this.api.form(s.formKey)));
      const defs = { ...this.forms() };
      for (const l of loaded) defs[l.definition.key] = l.definition;
      await this.codes.load(...Object.values(defs).flatMap((d) => formCodeTables(d)));
      this.forms.set(defs);
    } catch (err) {
      this.problem.set(toProblem(err).message);
    }
  }

  /** What the CJAMS "Expungement Status" pop-up says, shown before the option is saved. */
  protected expungeWarning(row: AllegationAppealRow): string {
    if (!this.expunge.action || row.expungementAction) return '';
    if (this.expunge.action === 'remove-maltreator')
      return `${this.who(row.maltreatorPersonId)} will no longer be associated with this allegation and will no longer be identified as its alleged maltreator.`;
    return 'Saving will remove the named alleged maltreator from this allegation and replace them with an unnamed person.';
  }

  protected saveStage(stage: string, answers: FormResponse): Promise<void> {
    const r = this.panel()?.row;
    if (!r) return Promise.resolve();
    return this.put(`appeals/${r.allegationId}/stages/${stage}`, { answers }, 'Appeal saved.');
  }

  protected saveFinalize(approve: boolean): Promise<void> {
    const r = this.panel()?.row;
    if (!r) return Promise.resolve();
    const body = { ...this.finalize, comment: this.finalize.comment || undefined, approve };
    return this.put(
      `appeals/${r.allegationId}/finalize`,
      body,
      approve ? 'Appeal finalized successfully.' : 'Finalization saved.',
    );
  }

  protected saveExpunge(): Promise<void> {
    const r = this.panel()?.row;
    if (!r) return Promise.resolve();
    const e = this.expunge;
    const body = {
      action: e.doNotExpunge || r.expungementAction ? null : e.action || null,
      doNotExpunge: e.doNotExpunge,
      manualExpungementComplete: e.manualExpungementComplete,
      lawEnforcementResult: e.lawEnforcementResult || undefined,
      narrative: e.narrative || undefined,
    };
    return this.put(`appeals/${r.allegationId}/expungement`, body, 'Expungement saved successfully.');
  }

  protected async closeAppeal(): Promise<void> {
    await this.run(async () => {
      await this.api.caseCommand(this.caseView().id, 'transitions/decide-appeal', this.closing);
      this.changed.emit('Appeal decided.');
    });
  }

  private put(path: string, body: unknown, message: string): Promise<void> {
    return this.run(async () => {
      await this.api.putCase(this.caseView().id, path, body, this.caseView().version);
      this.panel.set(null);
      this.changed.emit(message);
    });
  }

  private async run(work: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.problem.set('');
    try {
      await work();
    } catch (err) {
      const p = toProblem(err);
      this.problem.set([p.message, ...p.details.map((d) => d.message)].join(' '));
    } finally {
      this.busy.set(false);
    }
  }
}
