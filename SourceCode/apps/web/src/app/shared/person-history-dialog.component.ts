import {
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { shortDate } from '@ccwis/design/angular';
import { CcwisApi, type OutOfHomeHistory, type ProgramHistoryRow } from '../core/api/ccwis-api';
import { toProblem } from '../core/api/api';
import { CodeLabels } from './labels';

export type PersonHistoryKind = 'programs' | 'removals' | 'placements';

const TITLES: Record<PersonHistoryKind, string> = {
  programs: 'Program assignments',
  removals: 'Removal history',
  placements: 'Placement history',
};
const RECORDS: Record<string, string> = {
  'investigation.case': 'CPS case',
  'casework.service-case': 'Service case',
};
const CODE_TABLES = [
  'program-area',
  'sub-program-area',
  'program-end-reason',
  'removal-manner',
  'removal-reason',
  'discharge-reason',
  'placement-setting',
];

/**
 * Increment 213 (C-1.3): the person card's pop-ups, one native modal dialog: every program
 * assignment the person has had, the removal history (case, type, start, reason, end) and the
 * placement history. The server returns only what the viewer may see (removals and placements of
 * the cases they may read). Closing returns focus to the button that opened it.
 */
@Component({
  selector: 'ccwis-person-history-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dialog [attr.aria-labelledby]="id + '-h'" (close)="closed()">
      <div class="ds-stack">
        <h2 [id]="id + '-h'">
          {{ title() }}<span class="sr-only">: </span><span class="who"> {{ name() }}</span>
        </h2>
        @if (problem(); as p) {
          <p class="ds-error" role="alert">{{ p }}</p>
        } @else if (loading()) {
          <p role="status">Loading…</p>
        } @else {
          @switch (kind()) {
            @case ('programs') {
              <table class="ds-table" tabindex="0">
                <caption class="sr-only">
                  Program assignments of
                  {{
                    name()
                  }}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Program area</th>
                    <th scope="col">Sub area</th>
                    <th scope="col">Record</th>
                    <th scope="col">Start</th>
                    <th scope="col">End</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  @for (a of programs(); track a.id) {
                    <tr>
                      <td>{{ codes.label('program-area', a.programArea) }}</td>
                      <td>{{ codes.label('sub-program-area', a.subProgramArea) || '—' }}</td>
                      <td>{{ record(a.recordType) }}</td>
                      <td>{{ date(a.startOn) }}</td>
                      <td>
                        {{ a.endOn ? date(a.endOn) : '—' }}
                        @if (a.endReason) {
                          <span class="ds-muted">
                            ({{ codes.label('program-end-reason', a.endReason) }})</span
                          >
                        }
                      </td>
                      <td>{{ a.active ? 'Active' : 'Ended' }}</td>
                    </tr>
                  } @empty {
                    <tr>
                      <td colspan="6">No program assignments.</td>
                    </tr>
                  }
                </tbody>
              </table>
            }
            @case ('removals') {
              <table class="ds-table" tabindex="0">
                <caption class="sr-only">
                  Removal history of
                  {{
                    name()
                  }}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Case</th>
                    <th scope="col">Type</th>
                    <th scope="col">Start</th>
                    <th scope="col">Reason</th>
                    <th scope="col">End</th>
                  </tr>
                </thead>
                <tbody>
                  @for (r of history()?.removals ?? []; track r.id) {
                    <tr>
                      <td>{{ r.caseNumber }}</td>
                      <td>{{ codes.label('removal-manner', r.manner) }}</td>
                      <td>{{ date(r.removedAt) }}</td>
                      <td>{{ reasons(r.reasons) }}</td>
                      <td>
                        {{ r.exitAt ? date(r.exitAt) : 'In care' }}
                        @if (r.exitReason) {
                          <span class="ds-muted"> ({{ codes.label('discharge-reason', r.exitReason) }})</span>
                        }
                      </td>
                    </tr>
                  } @empty {
                    <tr>
                      <td colspan="5">No removals you can see.</td>
                    </tr>
                  }
                </tbody>
              </table>
            }
            @case ('placements') {
              <table class="ds-table" tabindex="0">
                <caption class="sr-only">
                  Placement history of
                  {{
                    name()
                  }}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Case</th>
                    <th scope="col">Setting</th>
                    <th scope="col">Provider</th>
                    <th scope="col">Start</th>
                    <th scope="col">End</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  @for (p of history()?.placements ?? []; track p.id) {
                    <tr>
                      <td>{{ p.caseNumber }}</td>
                      <td>{{ codes.label('placement-setting', p.setting) }}</td>
                      <td>{{ p.providerName ?? '—' }}</td>
                      <td>{{ date(p.startAt) }}</td>
                      <td>{{ p.endAt ? date(p.endAt) : 'Current' }}</td>
                      <td>{{ p.status }}</td>
                    </tr>
                  } @empty {
                    <tr>
                      <td colspan="6">No placements you can see.</td>
                    </tr>
                  }
                </tbody>
              </table>
            }
          }
        }
        <div class="actions">
          <button type="button" class="ds-btn" (click)="close()">Close</button>
        </div>
      </div>
    </dialog>
  `,
  styles: `
    dialog {
      width: min(52rem, calc(100vw - 2rem));
      max-height: calc(100vh - 2rem);
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
      background: var(--surface);
      color: var(--text);
      padding: 1rem 1.25rem;
    }
    dialog::backdrop {
      background: var(--backdrop, rgb(0 0 0 / 0.45));
    }
    h2 {
      font-size: var(--text-lg);
      margin: 0;
    }
    .who {
      font-weight: 400;
    }
    table {
      width: 100%;
      display: block;
      overflow-x: auto;
    }
    .actions {
      display: flex;
      justify-content: flex-end;
    }
    .actions .ds-btn {
      min-height: var(--target-min);
    }
  `,
})
export class PersonHistoryDialogComponent {
  private static next = 0;
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly personId = input.required<string>();
  readonly name = input.required<string>();

  protected readonly id = `phd-${PersonHistoryDialogComponent.next++}`;
  protected readonly kind = signal<PersonHistoryKind>('programs');
  protected readonly title = () => TITLES[this.kind()];
  protected readonly loading = signal(false);
  protected readonly problem = signal('');
  protected readonly programs = signal<ProgramHistoryRow[]>([]);
  protected readonly history = signal<OutOfHomeHistory | null>(null);
  protected readonly date = shortDate;
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private opener: HTMLElement | null = null;

  async open(kind: PersonHistoryKind, opener?: HTMLElement | null): Promise<void> {
    this.opener = opener ?? (document.activeElement as HTMLElement | null);
    this.kind.set(kind);
    this.problem.set('');
    this.loading.set(true);
    this.dialog().nativeElement.showModal();
    try {
      await this.codes.load(...CODE_TABLES).catch(() => undefined);
      if (kind === 'programs') this.programs.set(await this.api.programHistory(this.personId()));
      else this.history.set(await this.api.outOfHomeHistory(this.personId()));
    } catch (e) {
      this.problem.set(toProblem(e).message);
    } finally {
      this.loading.set(false);
    }
  }

  close(): void {
    this.dialog().nativeElement.close();
  }

  /** Focus goes back to the button that opened the pop-up (WCAG 2.4.3). */
  protected closed(): void {
    this.opener?.focus();
    this.opener = null;
  }

  protected record(type: string): string {
    return RECORDS[type] ?? type;
  }

  protected reasons(keys: readonly string[]): string {
    return keys.map((k) => this.codes.label('removal-reason', k)).join(', ') || '—';
  }
}
