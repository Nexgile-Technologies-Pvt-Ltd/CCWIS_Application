import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { PROFILE_SECTION } from './profile-context';
import { ProfileFormComponent } from './profile-form.component';
import { ProfileViewComponent } from './profile-view.component';
import { ProfileSectionsTabComponent } from './profile-tabs';

/**
 * The Profile section (C-2.1; increment 149's one-save CJAMS profile, moved out of the shell in
 * increment 214): the read view or the form, then other names and identifiers. Edit mode opens from
 * "Change the profile" or from `?edit=person` (the person card's Edit link, increment 213). Saving
 * shows "Person record saved." (the live walks wait for it).
 */
@Component({
  selector: 'ccwis-profile-identity',
  imports: [ProfileFormComponent, ProfileViewComponent, ProfileSectionsTabComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let p = ctx.person();
    <section class="ds-card ds-banded" aria-labelledby="demo-h">
      <header>
        <h2 id="demo-h">Profile</h2>
        @if (ctx.canEdit() && !ctx.editing()) {
          <button type="button" class="ds-btn small" (click)="ctx.editing.set(true)">
            Change the profile
          </button>
        } @else if (ctx.canEdit()) {
          <!-- CW-ASMT-001 (client): Save in sight at the top of the form too (the form's own Save and
               Cancel stay at its end); it submits the same form, with the same checks. -->
          <div class="head-actions">
            <button type="submit" form="pp-profile-form" class="ds-btn primary small" [disabled]="busy()">
              Save<span class="sr-only"> profile changes</span>
            </button>
            <button type="button" class="ds-btn small" [disabled]="busy()" (click)="cancel()">
              Cancel<span class="sr-only"> profile changes</span>
            </button>
          </div>
        }
      </header>
      <div class="ds-card-body">
        @if (ctx.editing() && ctx.canEdit()) {
          <ccwis-profile-form
            [person]="p"
            mode="update"
            [busy]="busy()"
            [problem]="problem()"
            submitLabel="Save the profile"
            formId="pp-profile-form"
            (submitted)="save($event)"
            (cancelled)="cancel()"
          />
        } @else {
          <ccwis-profile-view [person]="p" />
        }
      </div>
    </section>
    <ccwis-profile-sections-tab [keys]="keys" />
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }
    .head-actions {
      display: flex;
      gap: 0.5rem;
    }
    header {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      align-items: center;
      justify-content: space-between;
    }
  `,
})
export class ProfileIdentityComponent {
  private readonly api = inject(CcwisApi);
  protected readonly ctx = inject(PROFILE_SECTION);
  protected readonly busy = signal(false);
  protected readonly problem = signal<ApiProblem | null>(null);
  /** Other names and identifiers (with the verified flag, increment 214). */
  protected readonly keys = ['names', 'identifiers'];

  /** Increment 149: the whole profile in one save (PUT /persons/:id/profile, If-Match). */
  protected async save(body: Record<string, unknown>): Promise<void> {
    const p = this.ctx.person();
    this.problem.set(null);
    this.busy.set(true);
    try {
      await this.api.savePersonProfile(p.id, p.version, body);
      this.ctx.editing.set(false);
      await this.ctx.changed('Person record saved.');
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }

  protected cancel(): void {
    this.problem.set(null);
    this.ctx.editing.set(false);
  }
}
