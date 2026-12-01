import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  inject,
  Injector,
  input,
  type OnInit,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  type HealthFieldDef,
  healthFieldRequired,
  healthFieldShown,
  type HealthSubsectionDef,
  healthTypeFor,
} from '@ccwis/contracts';
import { AlertComponent, IconComponent } from '@ccwis/design/angular';
import { type ApiProblem, toProblem } from '../../../core/api/api';
import { PersonHealthApi } from '../../../core/api/person-health-api';
import { agencyToday } from '../../../core/session/session.service';
import { CodeLabels } from '../../../shared/labels';
import type { HealthRow } from './health-defs';

type Detail = { field: string; code: string; message: string };

/**
 * Video 10 validation (216–218): the add and edit form of one Health sub-section, drawn from its
 * definition (`@ccwis/contracts`): required and conditional answers, code lists, Yes/No radios,
 * dates (none in the future unless the field allows it) and uploads (category `medical`). The
 * server checks the same definition. Errors: a summary that takes focus and each message under its
 * field.
 */
@Component({
  selector: 'ccwis-health-entry-form',
  imports: [FormsModule, AlertComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let d = def();
    <form class="sub" (ngSubmit)="save()" novalidate>
      <fieldset>
        <legend>{{ legend() || (row() ? 'Edit' : 'Add') + ' ' + d.item }}</legend>
        @if (problem(); as p) {
          <div #summary tabindex="-1">
            <ds-alert type="error" [heading]="'The ' + d.item + ' was not saved'" [reference]="p.reference">
              <p>{{ p.message }}</p>
              @for (e of p.details; track $index) {
                <p>{{ e.message }}</p>
              }
            </ds-alert>
          </div>
        }
        <div class="grid">
          @for (f of fields(); track f.key) {
            @if (f.kind === 'yes-no' || f.kind === 'yes-no-unknown') {
              <fieldset class="choice" [attr.aria-describedby]="describedBy(f)">
                <legend>
                  {{ f.label }}
                  @if (required(f)) {
                    <span class="ds-req">(required)</span>
                  }
                </legend>
                @for (o of choices(f); track o[0]) {
                  <label class="ds-check"
                    ><input type="radio" [name]="fid(f)" [value]="o[0]" [(ngModel)]="draft[f.key]" />
                    {{ o[1] }}</label
                  >
                }
                @if (error(f); as m) {
                  <p class="ds-error" [id]="fid(f) + '-err'">{{ m }}</p>
                }
              </fieldset>
            } @else if (f.kind === 'bool') {
              <div class="ds-field">
                <label class="ds-check"
                  ><input type="checkbox" [id]="fid(f)" [name]="fid(f)" [(ngModel)]="draft[f.key]" />
                  {{ f.label }}</label
                >
              </div>
            } @else {
              <div class="ds-field" [class.wide]="f.kind === 'textarea'">
                <label [for]="fid(f)"
                  >{{ f.label }}
                  @if (required(f)) {
                    <span class="ds-req">(required)</span>
                  }
                </label>
                @switch (f.kind) {
                  @case ('code') {
                    <select
                      [id]="fid(f)"
                      [name]="fid(f)"
                      [(ngModel)]="draft[f.key]"
                      [attr.aria-describedby]="describedBy(f)"
                      [attr.aria-invalid]="!!error(f)"
                    >
                      <option value="">Choose…</option>
                      @for (o of codes.options(f.table ?? ''); track o.key) {
                        <option [value]="o.key">{{ o.label }}</option>
                      }
                    </select>
                  }
                  @case ('textarea') {
                    <textarea
                      [id]="fid(f)"
                      [name]="fid(f)"
                      rows="3"
                      maxlength="2000"
                      [(ngModel)]="draft[f.key]"
                      [attr.aria-describedby]="describedBy(f)"
                    ></textarea>
                  }
                  @case ('document') {
                    <input
                      [id]="fid(f)"
                      [name]="fid(f)"
                      type="file"
                      accept="application/pdf,image/jpeg,image/png"
                      (change)="pick(f, $event)"
                      [attr.aria-describedby]="describedBy(f)"
                      [attr.aria-invalid]="!!error(f)"
                    />
                    @if (draft[f.key]) {
                      <p class="ds-hint" [id]="fid(f) + '-done'">
                        <ds-icon name="check_circle" [size]="16" />
                        {{ uploaded()[f.key] ?? 'Document uploaded' }}
                      </p>
                    }
                  }
                  @default {
                    <input
                      [id]="fid(f)"
                      [name]="fid(f)"
                      [type]="inputType(f)"
                      [attr.max]="f.kind === 'date' && !f.future ? today : null"
                      [attr.min]="f.kind === 'number' ? 0 : null"
                      [attr.maxlength]="f.kind === 'text' ? 200 : null"
                      [(ngModel)]="draft[f.key]"
                      [attr.aria-describedby]="describedBy(f)"
                      [attr.aria-invalid]="!!error(f)"
                    />
                  }
                }
                @if (f.hint) {
                  <p class="ds-hint" [id]="fid(f) + '-hint'">{{ f.hint }}</p>
                }
                @if (error(f); as m) {
                  <p class="ds-error" [id]="fid(f) + '-err'">{{ m }}</p>
                }
              </div>
            }
          }
        </div>
        <div class="row">
          <button type="submit" class="ds-btn primary" [disabled]="busy()">
            <ds-icon name="check" [size]="18" /> Save {{ d.item }}
          </button>
          <button type="button" class="ds-btn" (click)="cancelled.emit()">Cancel</button>
        </div>
      </fieldset>
    </form>
  `,
  styles: `
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 14rem), 1fr));
      gap: var(--density-gap, 0.75rem) 1rem;
      align-items: start;
    }
    .wide {
      grid-column: 1 / -1;
    }
    .choice {
      border: 0;
      padding: 0;
      margin: 0;
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem 1rem;
    }
    .choice legend {
      font-weight: 600;
      margin-bottom: 0.25rem;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      margin-top: 0.75rem;
    }
  `,
})
export class HealthEntryFormComponent implements OnInit {
  private readonly api = inject(PersonHealthApi);
  private readonly injector = inject(Injector);
  protected readonly codes = inject(CodeLabels);
  readonly def = input.required<HealthSubsectionDef>();
  readonly personId = input.required<string>();
  /** The record to edit; none to add. */
  readonly row = input<HealthRow | null>(null);
  /** Sends the body another way (a medication change); the form's add and edit otherwise. */
  readonly send = input<((body: Record<string, unknown>) => Promise<unknown>) | null>(null);
  /** The legend's words when not "Add …" or "Edit …". */
  readonly legend = input('');
  readonly saved = output<string>();
  readonly cancelled = output<void>();

  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly uploaded = signal<Record<string, string>>({});
  private readonly summary = viewChild<ElementRef<HTMLElement>>('summary');
  protected readonly today = agencyToday();
  protected draft: Record<string, unknown> = {};

  ngOnInit(): void {
    const r = this.row();
    this.draft = r ? { ...r.values } : {};
    for (const f of this.def().fields)
      if (this.draft[f.key] === null) this.draft[f.key] = f.kind === 'bool' ? false : '';
  }

  /** The fields asked for the current answers. */
  protected fields(): HealthFieldDef[] {
    return this.def().fields.filter((f) => healthFieldShown(f, this.draft));
  }

  protected required(f: HealthFieldDef): boolean {
    return healthFieldRequired(f, this.draft);
  }

  protected fid(f: HealthFieldDef): string {
    return `${this.def().kind}-${f.key}`;
  }

  protected inputType(f: HealthFieldDef): string {
    return f.kind === 'date' ? 'date' : f.kind === 'time' ? 'time' : f.kind === 'number' ? 'number' : 'text';
  }

  protected choices(f: HealthFieldDef): [string, string][] {
    const base: [string, string][] = [
      ['yes', 'Yes'],
      ['no', 'No'],
    ];
    return f.kind === 'yes-no-unknown' ? [...base, ['unknown', 'Unknown']] : base;
  }

  protected error(f: HealthFieldDef): string | null {
    const path = `details.${this.def().kind}.${f.key}`;
    const p = this.problem();
    return p?.details.find((d) => d.field === path || (f.column && d.field === f.column))?.message ?? null;
  }

  protected describedBy(f: HealthFieldDef): string | null {
    const ids = [f.hint ? `${this.fid(f)}-hint` : null, this.error(f) ? `${this.fid(f)}-err` : null];
    const out = ids.filter(Boolean).join(' ');
    return out || null;
  }

  protected async pick(f: HealthFieldDef, e: Event): Promise<void> {
    const el = e.target as HTMLInputElement;
    const file = el.files?.[0];
    if (!file) return;
    this.problem.set(null);
    this.busy.set(true);
    try {
      this.draft[f.key] = await this.api.upload(this.personId(), file, `${f.label} — ${this.def().label}`);
      this.uploaded.update((u) => ({ ...u, [f.key]: `${file.name} uploaded` }));
    } catch (err) {
      this.refuse(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }

  protected async save(): Promise<void> {
    const missing = this.missing();
    if (missing.length)
      return this.refuse({
        status: 422,
        message: `Check the ${this.def().item}.`,
        details: missing,
        reference: '',
      });
    this.busy.set(true);
    this.problem.set(null);
    try {
      const r = this.row();
      const send = this.send();
      if (send) await send(this.body());
      else if (r) await this.api.update(this.personId(), r.id, this.body(), r.version);
      else await this.api.add(this.personId(), this.body());
      const noun = this.def().item;
      this.saved.emit(`${noun.charAt(0).toUpperCase()}${noun.slice(1)} saved.`);
    } catch (err) {
      this.refuse(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }

  private refuse(p: ApiProblem): void {
    this.problem.set(p);
    afterNextRender(() => this.summary()?.nativeElement.focus(), { injector: this.injector });
  }

  private missing(): Detail[] {
    const kind = this.def().kind;
    return this.fields()
      .filter((f) => this.required(f) && (this.draft[f.key] === undefined || this.draft[f.key] === ''))
      .map((f) => ({
        field: `details.${kind}.${f.key}`,
        code: 'REQUIRED',
        message: `Enter ${f.label.toLowerCase()}.`,
      }));
  }

  /** Columns at the top level, the rest in `details.<kind>`; hidden and empty answers left out. */
  body(): Record<string, unknown> {
    const def = this.def();
    const out: Record<string, unknown> = { type: healthTypeFor(def, this.draft) };
    const details: Record<string, unknown> = {};
    for (const f of def.fields) {
      if (!healthFieldShown(f, this.draft)) continue;
      let v = this.draft[f.key];
      if (typeof v === 'string') v = v.trim();
      if (f.kind === 'number' && v !== '' && v !== undefined && v !== null) v = Number(v);
      if (v === '' || v === undefined || v === null) {
        // An edit clears an answered column (dates to null, text to empty; codes are kept).
        if (f.column && this.row()) {
          if (f.column === 'fromOn' || f.column === 'toOn') out[f.column] = null;
          else if (f.column === 'provider') out[f.column] = '';
        }
        continue;
      }
      if (f.column) out[f.column] = v;
      else details[f.key] = v;
    }
    out['details'] = { [def.kind]: details };
    return out;
  }
}
