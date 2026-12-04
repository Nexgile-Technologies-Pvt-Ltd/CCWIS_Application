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
import { shortDate } from '@ccwis/design/angular';
import { CcwisApi, type AllegationDetail, type CaseView, type ChangeEntry } from '../../core/api/ccwis-api';
import { toProblem } from '../../core/api/api';
import { type BodyDiagramView, BodyDiagramsApi } from '../../shared/body-diagram/body-diagrams.api';
import { CodeLabels, personName } from '../../shared/labels';
import { MultiCheckComponent } from '../../shared/multi-check.component';
import { ChangeHistoryComponent } from './change-history.component';

type Draft = Record<string, string | boolean | string[]>;
type Allegation = CaseView['allegations'][number];

/** The CJAMS lists on the allegation (increment 153): field, code table, label. */
const LISTS = [
  ['injuryAreas', 'injury-area', 'Area of Injuries'],
  ['maltreatmentCharacteristics', 'maltreatment-characteristic', 'Maltreatment Characteristics'],
  ['injuryCharacteristics', 'injury-characteristic', 'Injury Characteristics'],
] as const;

/**
 * The CJAMS "Maltreatment allegation" tab (increment 89): for each allegation, the incident period
 * and time, location, injuries and characteristics, provider involvement, contribution to a fatality,
 * or that the allegation does not apply. Increment 153 (v1 @62m00s–64m00s): the three CJAMS lists,
 * Injury Characteristics Comments, the starred fields (Date of Incident, Time of Incident,
 * Maltreatment Characteristics Comments), Yes/No answers, Provider Involved Maltreatment locked until
 * "Change Provider involved Maltreatment?" is ticked, and the HISTORY.
 */
@Component({
  selector: 'ccwis-case-allegations',
  imports: [FormsModule, MultiCheckComponent, ChangeHistoryComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './case-allegations.component.html',
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    /* MOB-BODY-09: the copy button and what it added. */
    .from-diagram {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-3);
      margin: var(--space-3) 0;
    }
    /* Phase 2: each allegation is its own card: the who and what in the head, the form below. */
    .items {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
    }
    .items > li {
      border: 1px solid var(--line);
      border-radius: var(--radius-card);
      background: var(--surface);
      padding: var(--space-3) var(--space-4);
    }
    .items > li.ds-muted {
      border-style: dashed;
      text-align: center;
      padding: var(--space-5) var(--space-4);
    }
    .item-head {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-1) var(--space-3);
      align-items: baseline;
      justify-content: space-between;
      line-height: 1.45;
    }
    .item-head > strong {
      flex: 1 1 20rem;
    }
    /* UI refinement 2026-11-17: the who and what as labelled facts; the pipes become soft dividers
       (the words stay in the text, for search and screen readers). */
    .who {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: var(--space-1) var(--space-3);
      font-weight: 400;
    }
    .who .fact {
      display: inline-flex;
      flex-wrap: wrap;
      gap: 0 var(--space-1);
      align-items: baseline;
    }
    .who .k {
      color: var(--muted);
      font-size: var(--text-sm);
      font-weight: 600;
    }
    .who .v {
      font-weight: 700;
      color: var(--text);
    }
    .who .sep {
      font-size: 0;
      align-self: stretch;
      border-left: 1px solid var(--line);
    }
    .items > li > p {
      margin: var(--space-2) 0 0;
    }
    .narrative {
      white-space: pre-wrap;
    }
    details {
      margin-top: var(--space-3);
      border-top: 1px solid var(--line-soft);
      padding-top: var(--space-2);
    }
    details > summary {
      width: fit-content;
      min-height: 2rem;
      line-height: 1.5rem;
      padding: var(--space-1) var(--space-2);
      margin-left: calc(-1 * var(--space-2));
      border-radius: var(--control-radius);
      font-weight: 600;
      color: var(--link);
      cursor: pointer;
    }
    details > summary:hover {
      background: var(--hover);
    }
    details > summary:focus-visible {
      outline: 2px solid var(--focus);
      outline-offset: 2px;
    }
    form {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
      margin-top: var(--space-3);
    }
    form .ds-field,
    form .ds-check {
      margin: 0;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
      gap: var(--space-3) var(--space-4);
    }
    /* Incident information: the dates and time in one row; Approximate Date and the jurisdiction
       question together under them. */
    .grid.dates {
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr));
      align-items: start;
    }
    .grid.dates input {
      width: 100%;
    }
    .incident-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2) var(--space-6, 2rem);
    }
    .incident-row .yn {
      align-items: center;
    }
    .incident-row .yn legend {
      float: left;
      margin: 0 var(--space-3) 0 0;
    }
    /* The three characteristics panels: equal columns, equal heights, a scrolling list inside each,
       and the count of chosen items beside the heading. Stacked on narrow screens. */
    .char-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr));
      gap: var(--space-3);
      align-items: stretch;
    }
    @media (min-width: 62rem) {
      .char-grid {
        grid-template-columns: repeat(3, minmax(0, 1fr));
      }
    }
    .char-panel {
      position: relative;
      min-width: 0;
      border: 1px solid var(--line);
      border-radius: var(--radius-card);
      background: var(--surface);
      padding: var(--space-3);
    }
    .char-panel .count {
      position: absolute;
      top: var(--space-3);
      right: var(--space-3);
      font-size: var(--text-xs);
      font-weight: 700;
      color: var(--muted);
      padding: 0 var(--space-2);
      border: 1px solid var(--line);
      border-radius: var(--radius-pill, 999px);
      line-height: 1.25rem;
    }
    .char-panel ::ng-deep .multi {
      margin: 0;
    }
    .char-panel ::ng-deep .multi > legend {
      padding-right: 5.25rem;
      line-height: 1.3;
      font-weight: 700;
    }
    .char-panel ::ng-deep .multi .box {
      height: 12rem;
      max-height: none;
    }
    /* The two comments side by side once there is room, each the width of its column. */
    .comments {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 22rem), 1fr));
      gap: var(--space-3) var(--space-4);
      align-items: start;
    }
    .comments textarea,
    form > .ds-field > textarea {
      width: 100%;
    }
    .grid.provider {
      align-items: start;
    }
    .provider-col {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
    }
    .yn {
      border: 0;
      padding: 0;
      margin: 0;
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-1) var(--space-5);
    }
    .yn legend {
      font-weight: 600;
      padding: 0;
      margin-bottom: var(--space-1);
    }
    .actions {
      display: flex;
      justify-content: space-between;
      gap: var(--space-2);
      flex-wrap: wrap;
      padding-top: var(--space-3);
      border-top: 1px solid var(--line-soft);
    }
    /* The asterisk is in the markup; the shared marker's drawn one would show it twice. */
    .req {
      color: var(--error);
    }
    .req::before {
      content: none;
    }
  `,
})
export class CaseAllegationsComponent {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly case = input.required<CaseView>();
  readonly canWork = input(false);
  readonly changed = output<string>();

  protected readonly lists = LISTS;
  protected readonly busy = signal(false);
  protected readonly problem = signal('');
  protected readonly errors = signal<Record<string, string>>({});
  protected readonly openId = signal<string | null>(null);
  protected readonly history = signal<Record<string, ChangeEntry[] | null>>({});
  protected readonly date = shortDate;
  protected drafts: Record<string, Draft> = {};
  private readonly diagramsApi = inject(BodyDiagramsApi);
  /** MOB-BODY-09: the case's body diagrams from CCWIS Field (null without the injury category). */
  private readonly diagrams = signal<BodyDiagramView[] | null>(null);
  /** What the last copy added, per allegation. */
  protected readonly copied = signal<Record<string, string>>({});

  constructor() {
    void this.codes.load(...LISTS.map(([, table]) => table));
    effect(() => {
      const id = this.case().id;
      untracked(() => {
        void this.diagramsApi
          .list('cps', id)
          .then((d) => this.diagrams.set(d))
          .catch(() => this.diagrams.set(null));
      });
    });
  }

  /**
   * MOB-BODY-09: the injury areas and characteristics of the allegation's child's current body
   * diagrams (a corrected diagram counts once, as its correction). Same code tables as the allegation.
   */
  protected fromDiagrams(a: Allegation): { areas: string[]; types: string[] } | null {
    const current = (this.diagrams() ?? []).filter(
      (d) => d.childPersonId === a.victimPersonId && !d.replacedBy,
    );
    const areas = [...new Set(current.flatMap((d) => d.markers.map((m) => m.region)))];
    const types = [...new Set(current.flatMap((d) => d.markers.flatMap((m) => m.types)))];
    return areas.length ? { areas, types } : null;
  }

  /** Adds them to the draft; the worker reviews and saves as usual. */
  protected copyFromDiagrams(a: Allegation): void {
    const f = this.fromDiagrams(a);
    const d = this.drafts[a.id];
    if (!f || !d) return;
    const merge = (field: string, keys: string[]) => {
      const before = this.list(d, field);
      d[field] = [...before, ...keys.filter((k) => !before.includes(k))];
      return keys.filter((k) => !before.includes(k));
    };
    const areas = merge('injuryAreas', f.areas);
    const types = merge('injuryCharacteristics', f.types);
    const text = [
      areas.length ? `Area of Injuries: ${this.labels('injury-area', areas)}` : null,
      types.length ? `Injury Characteristics: ${this.labels('injury-characteristic', types)}` : null,
    ].filter(Boolean);
    this.copied.update((c) => ({
      ...c,
      [a.id]: text.length
        ? `Added from the body diagram. ${text.join('. ')}. Review them and save.`
        : 'Everything on the body diagram is already selected.',
    }));
  }

  protected who(personId: string | null): string {
    return personName(this.case().participants.find((p) => p.personId === personId)?.person);
  }

  protected labels(table: string, keys: readonly string[] | undefined): string {
    return (keys ?? []).map((k) => this.codes.label(table, k)).join(', ');
  }

  protected list(d: Draft, field: string): string[] {
    return (d[field] as string[] | undefined) ?? [];
  }

  protected toggle(a: Allegation, event: Event): void {
    if (!(event.target as HTMLDetailsElement).open) return;
    const d: Partial<AllegationDetail> = a.detail ?? {};
    this.drafts[a.id] = {
      notApplicable: d.notApplicable ?? false,
      incidentStart: d.incidentStart ?? a.incidentDate ?? '',
      incidentEnd: d.incidentEnd ?? '',
      incidentTime: d.incidentTime ?? '',
      approximate: d.approximate ?? false,
      // Video 1 f0242: the incident location starts as the intake's ("Child's residence").
      location: d.location ?? this.case().intakeSummary?.incidentLocation ?? '',
      otherJurisdiction: d.otherJurisdiction ?? false,
      injuryAreas: [...(d.injuryAreas ?? [])],
      maltreatmentCharacteristics: [...(d.maltreatmentCharacteristics ?? [])],
      injuryCharacteristics: [...(d.injuryCharacteristics ?? [])],
      injuryComment: d.injuryComment ?? '',
      characteristicsComment: d.characteristicsComment ?? '',
      providerInvolved: d.providerInvolved ?? false,
      fatalityContributing: d.fatalityContributing ?? false,
    };
    this.changeProvider[a.id] = false;
    this.errors.set({});
    this.openId.set(a.id);
  }

  /** CJAMS: Provider Involved Maltreatment is locked until "Change Provider involved Maltreatment?". */
  protected changeProvider: Record<string, boolean> = {};

  protected async showHistory(allegationId: string): Promise<void> {
    if (this.history()[allegationId]) {
      this.history.update((h) => ({ ...h, [allegationId]: null }));
      return;
    }
    try {
      const entries = await this.api.allegationHistory(this.case().id, allegationId);
      this.history.update((h) => ({ ...h, [allegationId]: entries }));
    } catch (err) {
      this.problem.set(toProblem(err).message);
    }
  }

  protected async save(allegationId: string): Promise<void> {
    const d = this.drafts[allegationId] ?? {};
    const body = Object.fromEntries(
      Object.entries(d).map(([k, v]) => [k, typeof v === 'string' ? v.trim() || null : v]),
    );
    // The starred fields, as CJAMS checks them before SAVE (the server checks the same).
    if (!d['notApplicable']) {
      const missing: Record<string, string> = {};
      if (!body['incidentStart']) missing['incidentStart'] = 'Please enter valid Date of Incident';
      if (!body['incidentTime']) missing['incidentTime'] = 'Please enter valid Time of Incident';
      if (!body['characteristicsComment'])
        missing['characteristicsComment'] = 'Please enter valid Maltreatment Characteristics Comments';
      this.errors.set(missing);
      if (Object.keys(missing).length) return;
    }
    this.busy.set(true);
    this.problem.set('');
    try {
      const version = this.case().allegations.find((a) => a.id === allegationId)?.detail?.version ?? 0;
      await this.api.saveAllegationDetail(this.case().id, allegationId, body, version);
      this.openId.set(null);
      this.history.update((h) => ({ ...h, [allegationId]: null }));
      this.changed.emit('Maltreatment recorded.');
    } catch (err) {
      const p = toProblem(err);
      this.errors.set(Object.fromEntries(p.details.map((x) => [x.field, x.message])));
      this.problem.set([p.message, ...p.details.map((x) => x.message)].join(' '));
    } finally {
      this.busy.set(false);
    }
  }
}
