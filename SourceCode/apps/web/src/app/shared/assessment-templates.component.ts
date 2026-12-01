import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { IconComponent } from '@ccwis/design/angular';

export interface TemplateRow {
  readonly template: string;
  readonly label: string;
  readonly dueDays: number;
  readonly legacy: boolean;
  /** Increment 201 (A-3): startable on this case; else why not (program assignment, legacy). */
  readonly offered?: boolean;
  readonly reason?: string;
  /** Increment 201 (A-4): completed on save, no supervisor approval. */
  readonly noApproval?: boolean;
  /** Increment 201 (A-2): the type's instances on this case (newest first) and the last status. */
  readonly lastStatus?: string;
  readonly instances?: readonly { id: string; label: string }[];
}

/**
 * Increment 154: the "Assessment Template" grid (CPS video v1 @40m38s; in-home video v3 @37m42s):
 * ACTION (launch), TITLE, DUE DAYS. A legacy template has no launch: it is view only.
 * Increment 201 (A-2, A-3, A-17): each type shows how many instances the case has and its last
 * status, and expands to its instances (each opens on the page); a type not offered for the case's
 * program assignments says why instead of a launch; legacy types appear only with instances.
 */
@Component({
  selector: 'ccwis-assessment-templates',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="table-wrap" tabindex="0" role="region" aria-label="Assessment Template">
      <table class="ds-table templates">
        <caption>
          Assessment Template
        </caption>
        <thead>
          <tr>
            <th scope="col">Action</th>
            <th scope="col">Title</th>
            @if (showDue()) {
              <th scope="col">Due days</th>
            }
            <th scope="col">On this case</th>
          </tr>
        </thead>
        <tbody>
          @for (t of rows(); track t.template) {
            <tr>
              <td>
                @if (t.legacy || t.offered === false) {
                  <span class="ds-muted">{{ t.reason || 'View only' }}</span>
                } @else if (canLaunch()) {
                  <button type="button" class="ds-btn small" (click)="launch.emit(t.template)">
                    <ds-icon name="launch" [size]="18" /><span class="sr-only">Start {{ t.label }}</span>
                  </button>
                }
              </td>
              <td>
                {{ t.label }}
                @if (t.legacy) {
                  <span class="ds-muted"> (legacy)</span>
                }
                @if (t.noApproval) {
                  <span class="ds-muted"> · completed on save</span>
                }
              </td>
              @if (showDue()) {
                <td>{{ t.dueDays || '' }}</td>
              }
              <td>
                @if (t.instances?.length) {
                  <button
                    type="button"
                    class="ds-btn small link"
                    [attr.aria-expanded]="open().includes(t.template)"
                    [attr.aria-controls]="'ti-' + t.template"
                    (click)="toggle(t.template)"
                  >
                    {{ t.instances!.length }} · {{ t.lastStatus
                    }}<span class="sr-only"> : show the {{ t.label }} instances</span>
                  </button>
                } @else {
                  <span class="ds-muted">None</span>
                }
              </td>
            </tr>
            @if (open().includes(t.template) && t.instances?.length) {
              <tr [id]="'ti-' + t.template">
                <td [attr.colspan]="showDue() ? 4 : 3">
                  <ul class="instances" [attr.aria-label]="t.label + ' instances'">
                    @for (i of t.instances; track i.id) {
                      <li>
                        <button type="button" class="ds-btn small link" (click)="openInstance.emit(i.id)">
                          {{ i.label }}
                        </button>
                      </li>
                    }
                  </ul>
                </td>
              </tr>
            }
          }
        </tbody>
      </table>
    </div>
  `,
  styles: `
    /* Unified pass (U-FORMS): a narrow Action column that holds its own text (a reason wraps inside
       it in small type), left-aligned headings and roomy cells, so titles never crowd the buttons. */
    .templates {
      width: 100%;
      border-collapse: collapse;
    }
    .templates caption {
      text-align: left;
      font-weight: 700;
      padding-bottom: var(--space-2);
    }
    .templates th,
    .templates td {
      padding: var(--space-2) var(--space-3);
      text-align: left;
      vertical-align: middle;
    }
    .templates th {
      white-space: nowrap;
    }
    .templates :is(th, td):first-child {
      width: 8rem;
      max-width: 8rem;
    }
    .templates td:first-child .ds-muted {
      display: block;
      font-size: var(--text-xs);
      line-height: 1.35;
      overflow-wrap: anywhere;
    }
    .templates td:last-child {
      white-space: nowrap;
    }
    .instances {
      list-style: none;
      margin: 0;
      padding: 0 0 0 1rem;
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
    }
    .link {
      min-height: var(--target-min, 44px);
    }
  `,
})
export class AssessmentTemplatesComponent {
  readonly rows = input.required<readonly TemplateRow[]>();
  readonly showDue = input(true);
  readonly canLaunch = input(false);
  readonly launch = output<string>();
  /** Increment 201 (A-2): an instance chosen from an expanded type. */
  readonly openInstance = output<string>();
  protected readonly open = signal<string[]>([]);

  protected toggle(template: string): void {
    this.open.update((o) => (o.includes(template) ? o.filter((x) => x !== template) : [...o, template]));
  }
}
