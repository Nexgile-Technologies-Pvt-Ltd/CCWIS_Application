import { ChangeDetectionStrategy, Component, computed, inject, type OnInit, signal } from '@angular/core';
import {
  AlertComponent,
  ConfirmService,
  DataGridComponent,
  type GridColumn,
  PageHeaderComponent,
  shortDateTime,
} from '@ccwis/design/angular';
import { type ApiProblem, problemText, toProblem } from '../../../core/api/api';
import { SessionService } from '../../../core/session/session.service';
import { type DeviceRow, MobileAdminApi } from './mobile-admin.api';

const STATUS: Readonly<Record<DeviceRow['status'], string>> = {
  active: 'Active',
  revoked: 'Revoked',
  wipe: 'Wipe ordered',
};
const TONE = { active: 'success', revoked: 'warning', wipe: 'error' } as const;
const PLATFORM: Readonly<Record<string, string>> = { ios: 'iPhone or iPad', android: 'Android' };

/**
 * CCWIS Field devices (C12; MOB-SEC-03; technical documentation §6.1 "Administrators see devices
 * and their pending counts, revoke access, set a wipe flag"). Revoking locks the app and stops it
 * syncing at its next contact; a wipe erases its CCWIS data then, unsent work included, so each asks
 * first. Needs `mobile.device.manage`.
 */
@Component({
  selector: 'ccwis-mobile-devices',
  imports: [AlertComponent, DataGridComponent, PageHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ds-page-header
      title="Mobile devices"
      subtitle="The phones and tablets that use CCWIS Field: who uses each, the work still waiting to reach CCWIS, and access"
      [crumbs]="[{ label: 'Administration', link: '/app/admin' }, { label: 'Mobile devices' }]"
      art="documents"
    />
    <div aria-live="polite">
      @if (notice()) {
        <ds-alert type="success">{{ notice() }}</ds-alert>
      }
    </div>
    @if (!canManage()) {
      <ds-alert type="info"
        >You do not have access to mobile devices. Ask your administrator if you need it.</ds-alert
      >
    } @else {
      @if (problem(); as p) {
        <ds-alert type="error" heading="That did not work" [reference]="p.reference"
          ><p>{{ text(p) }}</p></ds-alert
        >
      }
      <section class="ds-card ds-banded" aria-labelledby="dev-h">
        <header><h2 id="dev-h">Devices</h2></header>
        <div class="ds-card-body">
          <p class="hint">
            Revoke a lost or replaced device: it locks and stops syncing the next time it reaches CCWIS. Wipe
            erases its CCWIS data then, including work that has not been sent.
          </p>
          <ds-data-grid
            caption="Mobile devices"
            [columns]="columns"
            [rows]="devices()"
            [state]="state()"
            emptyMessage="No device has registered yet."
          />
        </div>
      </section>
    }
  `,
  styles: `
    .hint {
      margin: 0 0 var(--space-3);
      color: var(--muted);
      max-width: 70ch;
    }
  `,
})
export class MobileDevicesComponent implements OnInit {
  private readonly api = inject(MobileAdminApi);
  private readonly confirm = inject(ConfirmService);
  private readonly session = inject(SessionService);
  protected readonly canManage = computed(() => this.session.can('mobile.device.manage', 'use'));
  protected readonly devices = signal<DeviceRow[]>([]);
  protected readonly state = signal<'loading' | 'error' | 'ready'>('loading');
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly notice = signal('');
  protected readonly text = problemText;
  private readonly busy = signal(false);

  protected readonly columns: GridColumn<DeviceRow>[] = [
    { key: 'worker', label: 'Worker', value: (d) => d.workerName ?? 'Unknown worker' },
    {
      key: 'device',
      label: 'Device',
      value: (d) =>
        [d.model, `${PLATFORM[d.platform] ?? d.platform} ${d.osVersion}`].filter(Boolean).join(', '),
    },
    { key: 'app', label: 'App version', value: (d) => d.appVersion, nowrap: true },
    { key: 'status', label: 'Status', value: (d) => STATUS[d.status], pill: (d) => TONE[d.status] },
    {
      key: 'pending',
      label: 'Waiting to send',
      value: (d) => String(d.pendingCount),
      sortValue: (d) => d.pendingCount,
      align: 'end',
    },
    {
      key: 'contact',
      label: 'Last contact',
      value: (d) => shortDateTime(d.lastContactAt),
      sortValue: (d) => d.lastContactAt,
      nowrap: true,
    },
    {
      key: 'revoke',
      label: 'Revoke',
      value: () => '',
      sortable: false,
      filterable: false,
      action: {
        label: () => 'Revoke',
        run: (d) => void this.change(d, 'revoke'),
        disabled: (d) => d.status !== 'active' || this.busy(),
        ariaLabel: (d) => `Revoke the device of ${d.workerName ?? 'this worker'}`,
      },
    },
    {
      key: 'wipe',
      label: 'Wipe',
      value: () => '',
      sortable: false,
      filterable: false,
      action: {
        label: () => 'Wipe',
        run: (d) => void this.change(d, 'wipe'),
        disabled: (d) => d.status === 'wipe' || this.busy(),
        ariaLabel: (d) => `Wipe the device of ${d.workerName ?? 'this worker'}`,
      },
    },
  ];

  async ngOnInit(): Promise<void> {
    if (this.canManage()) await this.load();
  }

  private async load(): Promise<void> {
    try {
      this.devices.set(await this.api.devices());
      this.state.set('ready');
    } catch (err) {
      this.problem.set(toProblem(err));
      this.state.set('error');
    }
  }

  private async change(d: DeviceRow, action: 'revoke' | 'wipe'): Promise<void> {
    const who = d.workerName ?? 'this worker';
    const waiting = d.pendingCount
      ? ` ${d.pendingCount} item${d.pendingCount === 1 ? '' : 's'} on it had not reached CCWIS at its last contact.`
      : '';
    const ok = await this.confirm.ask(
      action === 'wipe'
        ? {
            title: 'Wipe this device?',
            message: `The device of ${who} erases its CCWIS data the next time it reaches CCWIS, including work that has not been sent.${waiting} This cannot be undone.`,
            confirmLabel: 'Wipe device',
            cancelLabel: 'Cancel',
            tone: 'danger',
          }
        : {
            title: 'Revoke this device?',
            message: `The device of ${who} locks and stops syncing the next time it reaches CCWIS. Its data stays encrypted on it.${waiting}`,
            confirmLabel: 'Revoke device',
            cancelLabel: 'Cancel',
            tone: 'danger',
          },
    );
    if (!ok) return;
    this.busy.set(true);
    this.problem.set(null);
    this.notice.set('');
    try {
      await this.api.setStatus(d.deviceId, action);
      this.notice.set(
        action === 'wipe' ? `The device of ${who} will be wiped.` : `The device of ${who} is revoked.`,
      );
      await this.load();
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
