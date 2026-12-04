import { ChangeDetectionStrategy, Component, effect, inject, input, signal, untracked } from '@angular/core';
import { shortDate, shortDateTime } from '@ccwis/design/angular';
import { CodeLabels } from '../labels';
import { type BodyDiagramView, type BodyMarkerView, BodyDiagramsApi } from './body-diagrams.api';
import type { BodyOutline } from './body-outline';
import { BODY_OUTLINES } from './generated/body-outlines';

const VIEW_LABEL: Readonly<Record<string, string>> = {
  front: 'Front',
  back: 'Back',
  left: 'Left side',
  right: 'Right side',
  head: 'Head and face',
};
/** As the app's PDF (MobileApp body-diagram/pdf.ts): the marker's radius in outline units. */
const MARK_RADIUS = 7;

interface Numbered {
  readonly m: BodyMarkerView;
  readonly n: number;
}

/** "3 × 1.5 cm", "3 cm long", "1.5 cm wide" (as the app's describe.ts sizeText). */
export function sizeText(m: Pick<BodyMarkerView, 'lengthCm' | 'widthCm'>): string | null {
  const n = (v: number) => String(Math.round(v * 10) / 10);
  if (m.lengthCm !== null && m.widthCm !== null) return `${n(m.lengthCm)} × ${n(m.widthCm)} cm`;
  if (m.lengthCm !== null) return `${n(m.lengthCm)} cm long`;
  if (m.widthCm !== null) return `${n(m.widthCm)} cm wide`;
  return null;
}

/**
 * The read-only body-diagram viewer (MOB-BODY-12; technical documentation §11, "Web viewer:
 * read-only, same outlines and coordinates, in the CPS and service case contact-note screens"). Each
 * diagram a worker recorded in CCWIS Field on this note: the outline views with numbered markers,
 * drawn from the same outline data the app uses, and each marker's details. Shows nothing for a user
 * without the restricted injury category (decision D12); CCWIS audits every read.
 */
@Component({
  selector: 'ccwis-body-diagrams',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (diagrams()?.length) {
      <section class="bd" aria-label="Body diagrams">
        <h3>Body diagrams</h3>
        @for (d of diagrams(); track d.id) {
          <article class="diagram">
            <h4>{{ childName(d.childPersonId) }}, {{ when(d.capturedAt) }}</h4>
            @if (d.replacedBy) {
              <p class="note">Corrected by a later diagram.</p>
            }
            @if (d.previousId) {
              <p class="note">This diagram corrects an earlier one.</p>
            }
            @if (d.noVisibleInjuries) {
              <p>No visible injuries observed.</p>
            }
            <div class="views">
              @for (v of views(d); track v.key) {
                <figure>
                  <svg
                    [attr.viewBox]="'0 0 ' + v.outline.width + ' ' + v.outline.height"
                    role="img"
                    [attr.aria-label]="
                      v.label + ' view, ' + v.marks.length + (v.marks.length === 1 ? ' marker' : ' markers')
                    "
                  >
                    @for (s of v.outline.shapes; track $index) {
                      <path [attr.d]="s.d" [attr.class]="s.kind" />
                    }
                    @for (l of v.outline.labels; track $index) {
                      <text
                        class="label"
                        [attr.x]="l.x"
                        [attr.y]="l.y"
                        [attr.font-size]="l.size"
                        text-anchor="middle"
                      >
                        {{ l.text }}
                      </text>
                    }
                    @for (k of v.marks; track k.m.id) {
                      <g>
                        <circle
                          class="mark"
                          [attr.cx]="k.m.x * v.outline.width"
                          [attr.cy]="k.m.y * v.outline.height"
                          [attr.r]="radius"
                        />
                        <text
                          class="mark-n"
                          [attr.x]="k.m.x * v.outline.width"
                          [attr.y]="k.m.y * v.outline.height + 3"
                          text-anchor="middle"
                        >
                          {{ k.n }}
                        </text>
                      </g>
                    }
                  </svg>
                  <figcaption>{{ v.label }}</figcaption>
                </figure>
              }
            </div>
            @if (d.markers.length) {
              <ol class="markers">
                @for (k of numbered(d); track k.m.id) {
                  <li>
                    <strong>{{ codes.label('injury-area', k.m.region) }}</strong
                    >{{ types(k.m) ? ': ' + types(k.m) : '' }}{{ details(k.m) ? '. ' + details(k.m) : '' }}
                    @if (k.m.description) {
                      <br />What was seen: {{ k.m.description }}
                    }
                    @if (k.m.childStatement) {
                      <br />The child said: {{ k.m.childStatement }}
                    }
                    @if (k.m.caregiverExplanation) {
                      <br />The caregiver's explanation: {{ k.m.caregiverExplanation }}
                    }
                    <br /><span class="muted"
                      >Observed {{ whenTime(k.m.observedAt)
                      }}{{ k.m.observedByName ? ' by ' + k.m.observedByName : ''
                      }}{{
                        k.m.photoIds.length
                          ? ' · ' + k.m.photoIds.length + (k.m.photoIds.length === 1 ? ' photo' : ' photos')
                          : ''
                      }}</span
                    >
                  </li>
                }
              </ol>
            }
          </article>
        }
      </section>
    }
  `,
  styles: `
    .bd {
      margin-top: var(--space-4);
    }
    .diagram {
      border-top: 1px solid var(--line-soft);
      padding-top: var(--space-3);
    }
    .views {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-3);
    }
    figure {
      margin: 0;
      width: min(100%, 14rem);
    }
    figcaption {
      text-align: center;
      color: var(--muted);
    }
    svg {
      width: 100%;
      height: auto;
    }
    path.body {
      fill: #ffffff;
      stroke: #1b1b1b;
      stroke-width: 1.2;
    }
    path.zone {
      fill: none;
      stroke: #565c65;
      stroke-width: 0.8;
      stroke-dasharray: 3 2;
    }
    path.guide {
      fill: none;
      stroke: #a9aeb1;
      stroke-width: 0.8;
    }
    .label {
      fill: #565c65;
    }
    .mark {
      fill: #1a4480;
      stroke: #ffffff;
      stroke-width: 1;
    }
    .mark-n {
      fill: #ffffff;
      font-size: 8px;
      font-weight: 700;
    }
    .note,
    .muted {
      color: var(--muted);
    }
  `,
})
export class BodyDiagramsComponent {
  private readonly api = inject(BodyDiagramsApi);
  protected readonly codes = inject(CodeLabels);
  readonly caseKind = input.required<'cps' | 'service'>();
  readonly caseId = input.required<string>();
  /** The note's diagrams; null for every diagram on the case. */
  readonly contactId = input<string | null>(null);
  readonly people = input<readonly { readonly personId: string; readonly name: string }[]>([]);
  protected readonly diagrams = signal<BodyDiagramView[] | null>(null);
  protected readonly radius = MARK_RADIUS;
  protected readonly when = shortDate;
  protected readonly whenTime = shortDateTime;

  constructor() {
    void this.codes.load('injury-area', 'injury-characteristic');
    effect(() => {
      const [kind, id, contact] = [this.caseKind(), this.caseId(), this.contactId()];
      untracked(() => {
        this.diagrams.set(null);
        void this.api
          .list(kind, id, contact)
          .then((d) => this.diagrams.set(d))
          .catch(() => this.diagrams.set(null));
      });
    });
  }

  protected childName(personId: string): string {
    return this.people().find((p) => p.personId === personId)?.name ?? 'Child';
  }

  /** Markers numbered in the order they were observed (as the app's list and PDF). */
  protected numbered(d: BodyDiagramView): Numbered[] {
    return d.markers.map((m, i) => ({ m, n: i + 1 }));
  }

  /** The outline views that carry markers, each on the outline version its markers were placed on. */
  protected views(
    d: BodyDiagramView,
  ): { key: string; label: string; outline: BodyOutline; marks: Numbered[] }[] {
    const out = new Map<string, { key: string; label: string; outline: BodyOutline; marks: Numbered[] }>();
    for (const k of this.numbered(d)) {
      const o = BODY_OUTLINES.find((x) => x.id === k.m.outline.id && x.version === k.m.outline.version);
      if (!o) continue;
      const key = `${o.id}@${o.version}`;
      const entry = out.get(key) ?? { key, label: VIEW_LABEL[o.view] ?? o.view, outline: o, marks: [] };
      entry.marks.push(k);
      out.set(key, entry);
    }
    return [...out.values()];
  }

  protected types(m: BodyMarkerView): string {
    return m.types.map((t) => this.codes.label('injury-characteristic', t)).join(', ');
  }

  protected details(m: BodyMarkerView): string {
    return [
      sizeText(m),
      m.colour,
      m.pattern,
      m.count !== null ? `${m.count} ${m.count === 1 ? 'mark' : 'marks'}` : null,
    ]
      .filter(Boolean)
      .join(', ');
  }
}
