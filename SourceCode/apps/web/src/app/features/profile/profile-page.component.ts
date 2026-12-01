import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { AvatarComponent, PageHeaderComponent, SectionCardComponent } from '@ccwis/design/angular';
import { SessionService } from '../../core/session/session.service';
import { groupAccess } from './profile-access';

/**
 * Increment 198 (product owner 2026-11-03: the header's module grid goes; what a user may do shows
 * under their profile, and administrators grant it in the admin panel): a read-only page with who
 * the user is, their role title and what they can access: the effective permissions of all their
 * roles and administrator add-ons combined, grouped by area. There is no role to switch.
 * Increment 255 (look kit): the header's drawing and banded section cards.
 */
@Component({
  selector: 'ccwis-profile-page',
  imports: [PageHeaderComponent, SectionCardComponent, AvatarComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ds-page-header
      title="My profile"
      subtitle="Who you are in the system and what you can access."
      [crumbs]="[{ label: 'Workspace', link: '/app/home' }, { label: 'My profile' }]"
      art="documents"
    />
    @if (sessions.session(); as s) {
      <div class="layout">
        <ds-section-card heading="About you" banded>
          <div class="who">
            <ds-avatar [name]="s.displayName" />
            <dl>
              <dt>Name</dt>
              <dd>{{ s.displayName }}</dd>
              <dt>Email</dt>
              <dd>{{ s.profile?.email || 'Not recorded' }}</dd>
              <!-- Increment 222: assessments pre-fill it; an administrator records it. -->
              <dt>Work phone</dt>
              <dd>{{ s.profile?.phone || 'Not recorded' }}</dd>
              <dt>Team</dt>
              <dd>{{ s.profile?.team || 'Not recorded' }}</dd>
              <dt>Agency</dt>
              <dd>{{ s.agencyName }}</dd>
            </dl>
          </div>
        </ds-section-card>
        <ds-section-card heading="Your role" banded>
          <p class="role">{{ role() }}</p>
          <p class="note">
            Your access combines everything you have been granted. To change it, ask an administrator; roles
            and permissions are granted in the admin panel.
          </p>
        </ds-section-card>
      </div>
      <ds-section-card heading="What you can access" [count]="areas().length" banded>
        <!-- Phase 2: the areas as a grid of small cards (two or three across on wide screens). -->
        <div class="areas">
          @for (a of areas(); track a.area) {
            <section class="area" [attr.aria-labelledby]="'area-' + $index">
              <h3 [id]="'area-' + $index">{{ a.area }}</h3>
              <table>
                <caption class="sr-only">
                  {{
                    a.area
                  }}: functions and access
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Function</th>
                    <th scope="col">Access</th>
                    <th scope="col">Also allowed</th>
                  </tr>
                </thead>
                <tbody>
                  @for (i of a.items; track i.key) {
                    <tr>
                      <td>{{ i.label }}</td>
                      <td>{{ i.level }}</td>
                      <td>{{ i.also.length ? i.also.join(', ') : '—' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </section>
          } @empty {
            <p>You have no access granted yet.</p>
          }
        </div>
      </ds-section-card>
    }
  `,
  styles: `
    .layout {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 22rem), 1fr));
      gap: var(--density-gap, 1rem);
      margin-bottom: var(--density-gap, 1rem);
    }
    .who {
      display: flex;
      gap: 1rem;
      align-items: flex-start;
    }
    dl {
      margin: 0;
      display: grid;
      grid-template-columns: auto 1fr;
      gap: 0.35rem 1rem;
    }
    dt {
      font-weight: 600;
      color: var(--muted);
    }
    dd {
      margin: 0;
      overflow-wrap: anywhere;
    }
    .role {
      font-size: var(--text-lg, 1.125rem);
      font-weight: 700;
      margin: 0 0 0.75rem;
    }
    .note {
      color: var(--muted);
      margin: 0;
    }
    .areas {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 22rem), 1fr));
      gap: var(--space-4);
      align-items: start;
    }
    .area {
      min-width: 0;
      border: 1px solid var(--line);
      border-radius: var(--radius-md);
      overflow: hidden;
      background: var(--surface);
    }
    .area h3 {
      font-size: var(--text-md, 1rem);
      margin: 0;
      padding: var(--space-2) var(--space-3);
      border-bottom: 1px solid var(--line);
    }
    table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      font-size: var(--text-sm);
    }
    th,
    td {
      text-align: left;
      padding: var(--space-2) var(--space-3);
      border-bottom: 1px solid var(--line-soft);
    }
    th {
      font-size: var(--text-xs);
      color: var(--muted);
      background: var(--surface-sunken, var(--hover));
    }
    tbody tr:last-child td {
      border-bottom: 0;
    }
    /* Phase 2: room for "Also allowed" values (e.g. "approve, supervisor") so words never split mid-word. */
    th:first-child {
      width: 36%;
    }
    /* Unified pass: "View and work" on one line where the card is wide enough. */
    th:nth-child(2) {
      width: 34%;
    }
    td {
      overflow-wrap: break-word;
    }
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
  `,
})
export class ProfilePageComponent {
  protected readonly sessions = inject(SessionService);
  /** The primary role title: the first role the user holds (several roles combine; none is switched). */
  protected readonly role = computed(() => {
    const s = this.sessions.session();
    return s?.profile?.roleNames?.[0] ?? s?.roles[0] ?? 'No role assigned';
  });
  protected readonly areas = computed(() => groupAccess(this.sessions.session()?.permissions ?? {}));
}
