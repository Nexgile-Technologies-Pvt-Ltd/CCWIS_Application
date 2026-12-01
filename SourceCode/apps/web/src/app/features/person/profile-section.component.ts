import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlertComponent, IconComponent, shortDate } from '@ccwis/design/angular';
import { CcwisApi, type ProfileSection, type SectionItem } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels } from '../../shared/labels';
import { type AddressSuggestion, fillAddress } from '../../shared/address-lookup';
import { AddressSearchComponent } from '../../shared/address-search.component';
import type { FieldDef, SectionDef } from './profile-sections';

type Draft = Record<string, string | boolean>;

/**
 * One profile section (names, addresses, health …): the list with its history, and one form to add
 * or change an entry. Entries are ended with a "To" date; "entered in error" removes them with a reason.
 */
@Component({
  selector: 'ccwis-profile-section',
  imports: [FormsModule, AlertComponent, IconComponent, AddressSearchComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './profile-section.component.html',
  styleUrl: './person-profile.component.css',
})
export class ProfileSectionComponent {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly personId = input.required<string>();
  readonly def = input.required<SectionDef>();
  readonly section = input.required<ProfileSection>();
  readonly canEdit = input(false);
  readonly changed = output<string>();

  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly editing = signal<string | null>(null);
  protected readonly removing = signal<string | null>(null);
  protected readonly revealed = signal<Record<string, string>>({});
  protected readonly date = shortDate;
  protected draft: Draft = {};
  protected removeReason = '';
  /** Increment 149: the API section (phones and e-mails share contacts) and the entries listed here. */
  protected readonly path = computed(() => `sections/${this.def().apiKey ?? this.def().key}`);
  protected readonly items = computed(() => {
    const filter = this.def().filter;
    return filter ? this.section().items.filter((i) => filter(i)) : this.section().items;
  });

  /** Address lookup: the chosen suggestion fills the address fields of the form. */
  protected fillAddress(s: AddressSuggestion): void {
    fillAddress(
      this.draft,
      s,
      { line1: 'line1', city: 'city', state: 'state', county: 'county', postalCode: 'postalCode' },
      { state: this.codes.options('us-state'), county: this.codes.options('county') },
    );
  }

  protected options(f: FieldDef): { key: string; label: string }[] {
    const exclude = f.exclude ?? [];
    return this.codes.options(f.table ?? '').filter((o) => !exclude.includes(o.key));
  }

  /** CJAMS address card: "Known danger", "No known danger" (video 3 f0076). */
  protected danger(item: SectionItem): string {
    const v = item['knownDanger'];
    return v === 'yes'
      ? 'Known danger'
      : v === 'no'
        ? 'No known danger'
        : v === 'unknown'
          ? 'Danger unknown'
          : '';
  }

  /** CJAMS "Current Address" radio (video 3 f0076). */
  protected makeCurrent = (item: SectionItem) =>
    this.run(async () => {
      await this.api.personPost(this.personId(), `addresses/${item.id}/current`);
      return 'Current address saved.';
    });

  protected fid(f: FieldDef): string {
    return `${this.def().key}-${f.key}`;
  }

  /** One line per entry: the coded and text fields in order, then the period. */
  protected summary(item: SectionItem): string {
    const parts = this.def()
      .fields.filter((f) => !['fromOn', 'toOn', 'note'].includes(f.key))
      .flatMap((f) => {
        const v = item[f.key];
        if (v === null || v === undefined || v === '' || v === false) return [];
        if (f.kind === 'bool') return [f.summaryLabel ?? f.label];
        if (f.key === 'knownDanger') return [this.danger(item)];
        if (f.kind === 'code') return [this.codes.label(f.table ?? '', String(v))];
        if (f.kind === 'money') return [`${(Number(v) / 100).toFixed(2)}`];
        if (f.kind === 'number') return [`${v} ${f.label.toLowerCase()}`];
        if (f.kind === 'date') return [`${f.label.toLowerCase()} ${this.date(String(v))}`];
        return [String(v)];
      });
    return parts.join(' · ');
  }

  protected period(item: SectionItem): string {
    const from = item['fromOn'] ? this.date(String(item['fromOn'])) : '';
    const to = item['toOn'] ? this.date(String(item['toOn'])) : '';
    if (!from && !to) return '';
    return to ? `${from || '…'} to ${to}` : `since ${from}`;
  }

  protected startAdd(): void {
    this.draft = Object.fromEntries(this.def().fields.map((f) => [f.key, f.kind === 'bool' ? false : '']));
    if (this.def().apiKey === 'contacts') this.draft['safeToContact'] = true;
    this.editing.set('new');
  }

  protected startEdit(item: SectionItem): void {
    this.draft = Object.fromEntries(
      this.def().fields.map((f) => {
        const v = item[f.key];
        if (f.kind === 'bool') return [f.key, v === true];
        if (f.kind === 'money') return [f.key, v === null ? '' : (Number(v) / 100).toFixed(2)];
        if (f.kind === 'number') return [f.key, v === null || v === undefined ? '' : String(v)];
        // Identifiers come back masked; the number must be entered again to change it.
        if (this.def().key === 'identifiers' && f.key === 'value') return [f.key, ''];
        return [f.key, v === null || v === undefined ? '' : String(v)];
      }),
    );
    this.editing.set(item.id);
  }

  protected cancel(): void {
    this.editing.set(null);
    this.problem.set(null);
  }

  /** Video 10 (C-2.4): the server asked whether the new primary replaces the current one. */
  protected readonly replacing = signal<{ question: string; detail: string } | null>(null);

  protected keepPrimary(): void {
    this.replacing.set(null);
    this.draft['preferred'] = false;
  }

  protected save = (replacePrimary = false) =>
    this.run(async () => {
      this.replacing.set(null);
      const body: Record<string, unknown> = { ...(this.def().fixed ?? {}) };
      if (replacePrimary) body['replacePrimary'] = true;
      for (const f of this.def().fields) {
        const v = this.draft[f.key];
        if (f.kind === 'bool') body[f.key] = v === true;
        else if (f.kind === 'money') body[f.key] = Math.round(Number(v || 0) * 100);
        else if (f.kind === 'number') body[f.key] = v === '' || v === null ? null : Math.round(Number(v));
        else if (typeof v === 'string' && v.trim()) body[f.key] = v.trim();
        else if (f.kind === 'date') body[f.key] = null;
      }
      const id = this.editing();
      const path = this.path();
      // Increment 142 (F4 phase 2): the item's version, sent as If-Match.
      const version = this.section().items.find((i) => i.id === id)?.version ?? 0;
      if (id && id !== 'new') await this.api.personPut(this.personId(), `${path}/${id}`, body, version);
      else await this.api.personPost(this.personId(), path, body);
      this.editing.set(null);
      return `${capital(this.def().item)} saved.`;
    });

  protected remove = (item: SectionItem) =>
    this.run(async () => {
      await this.api.personPost(this.personId(), `${this.path()}/${item.id}/remove`, {
        reason: this.removeReason,
      });
      this.removing.set(null);
      this.removeReason = '';
      return `${capital(this.def().item)} removed.`;
    });

  protected reveal = (item: SectionItem) =>
    this.run(async () => {
      const r = await this.api.personPost<{ value: string }>(
        this.personId(),
        `identifiers/${item.id}/reveal`,
      );
      this.revealed.update((m) => ({ ...m, [item.id]: r.value }));
      return '';
    });

  private async run(work: () => Promise<string>): Promise<void> {
    this.problem.set(null);
    this.busy.set(true);
    try {
      const message = await work();
      if (message) this.changed.emit(message);
    } catch (err) {
      const p = toProblem(err);
      const ask = p.details.find((d) => d.code === 'REPLACE_PRIMARY');
      if (ask) this.replacing.set({ question: p.message, detail: ask.message });
      else this.problem.set(p);
    } finally {
      this.busy.set(false);
    }
  }
}

const capital = (s: string) => `${s[0]?.toUpperCase() ?? ''}${s.slice(1)}`;
