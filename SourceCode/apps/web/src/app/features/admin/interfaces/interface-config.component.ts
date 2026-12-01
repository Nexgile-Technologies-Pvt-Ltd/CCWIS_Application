import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlertComponent } from '@ccwis/design/angular';
import { type ApiProblem, toProblem } from '../../../core/api/api';
import { type AdapterRow, type ConfigInput, InterfacesApi } from './interfaces.api';

/**
 * Increment 166: an agency's configuration of one adapter: enabled, event-driven or scheduled, the
 * mapping version, the transport and the deployment's endpoint name, and the adapter's settings.
 * A secret is entered by name only (env:NAME or sm:path). Saved with If-Match; the server validates.
 */
@Component({
  selector: 'ccwis-interface-config',
  imports: [FormsModule, AlertComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let a = adapter();
    <section class="ds-card ds-banded" aria-labelledby="cfg-h">
      <header>
        <h2 id="cfg-h">Configuration: {{ a.name }}</h2>
      </header>
      <div class="ds-card-body">
        <p>
          {{ a.description }} <span class="cite">({{ a.cite }})</span>
        </p>
        @if (problem(); as p) {
          <ds-alert type="error" heading="The configuration was not saved" [reference]="p.reference">
            <p>{{ p.message }}</p>
            <ul>
              @for (d of p.details; track $index) {
                <li>{{ d.field }}: {{ d.message }}</li>
              }
            </ul>
          </ds-alert>
        }
        <form (ngSubmit)="save()">
          <div class="ds-field">
            <label><input type="checkbox" name="enabled" [(ngModel)]="form.enabled" /> Enabled</label>
          </div>
          @if (a.direction !== 'inbound') {
            <fieldset class="ds-field">
              <legend>When to deliver</legend>
              <label
                ><input type="radio" name="trigger" value="event" [(ngModel)]="form.trigger" /> As each event
                happens</label
              >
              <label
                ><input type="radio" name="trigger" value="schedule" [(ngModel)]="form.trigger" /> On a
                schedule</label
              >
            </fieldset>
            @if (form.trigger === 'schedule') {
              <div class="ds-field">
                <label for="cfg-every">Every (minutes)</label>
                <input
                  id="cfg-every"
                  name="every"
                  type="number"
                  min="5"
                  max="1440"
                  [(ngModel)]="form.everyMinutes"
                />
              </div>
            }
          }
          <div class="ds-field">
            <label for="cfg-mapping">Mapping version</label>
            <select id="cfg-mapping" name="mapping" [(ngModel)]="form.mappingVersion">
              @for (m of a.mappings; track m.version) {
                <option [ngValue]="m.version">Version {{ m.version }}</option>
              }
            </select>
          </div>
          <div class="ds-field">
            <label for="cfg-transport">Transport</label>
            <select id="cfg-transport" name="transport" [(ngModel)]="form.transport">
              @for (t of a.transports; track t) {
                <option [value]="t">{{ t }}</option>
              }
            </select>
          </div>
          <div class="ds-field">
            <label for="cfg-endpoint">Endpoint name</label>
            <span class="ds-hint" id="cfg-endpoint-hint"
              >The name the deployment gives the folder or address, never the address itself.</span
            >
            <input
              id="cfg-endpoint"
              name="endpoint"
              aria-describedby="cfg-endpoint-hint"
              [(ngModel)]="form.endpointName"
            />
          </div>
          @for (s of a.settings; track s.key) {
            <div class="ds-field">
              @if (s.type === 'boolean') {
                <label
                  ><input type="checkbox" [name]="s.key" [(ngModel)]="settings[s.key]" /> {{ s.label }}</label
                >
              } @else {
                <label [for]="'cfg-s-' + s.key">{{ s.label }}{{ s.required ? '' : ' (optional)' }}</label>
                @if (s.type === 'secret-ref') {
                  <span class="ds-hint" [id]="'cfg-s-' + s.key + '-hint'"
                    >The name of the secret, for example env:NAME or sm:path. Never the secret.</span
                  >
                }
                <input
                  [id]="'cfg-s-' + s.key"
                  [name]="s.key"
                  [type]="s.type === 'integer' ? 'number' : 'text'"
                  [attr.aria-describedby]="s.type === 'secret-ref' ? 'cfg-s-' + s.key + '-hint' : null"
                  [(ngModel)]="settings[s.key]"
                />
              }
            </div>
          }
          <button type="submit" class="ds-btn primary" [disabled]="busy()">Save the configuration</button>
        </form>
        <h3>Field mapping (version {{ form.mappingVersion }})</h3>
        <table class="grid">
          <caption class="sr-only">
            Field mapping
          </caption>
          <thead>
            <tr>
              <th scope="col">Source field</th>
              <th scope="col">Target field</th>
              <th scope="col">Required</th>
            </tr>
          </thead>
          <tbody>
            @for (f of mappingFields(); track f.to) {
              <tr>
                <td>{{ f.from }}</td>
                <td>{{ f.to }}</td>
                <td>{{ f.required ? 'Yes' : 'No' }}</td>
              </tr>
            } @empty {
              <tr>
                <td colspan="3">
                  No fields are mapped: the message is checked against its contract instead.
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    </section>
  `,
  styleUrl: './interfaces.css',
})
export class InterfaceConfigComponent {
  private readonly api = inject(InterfacesApi);
  readonly adapter = input.required<AdapterRow>();
  readonly saved = output<string>();
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected form: Omit<ConfigInput, 'settings'> = this.blank();
  protected settings: Record<string, unknown> = {};

  constructor() {
    effect(() => {
      const a = this.adapter();
      const c = a.config;
      this.form = c
        ? {
            enabled: c.enabled,
            trigger: c.trigger,
            everyMinutes: c.everyMinutes,
            mappingVersion: c.mappingVersion,
            transport: c.transport,
            endpointName: c.endpointName,
          }
        : {
            ...this.blank(),
            mappingVersion: Math.max(...a.mappings.map((m) => m.version)),
            transport: a.transports[0] ?? '',
          };
      this.settings = { ...(c?.settings ?? {}) };
      this.problem.set(null);
    });
  }

  protected mappingFields() {
    return this.adapter().mappings.find((m) => m.version === Number(this.form.mappingVersion))?.fields ?? [];
  }

  protected async save(): Promise<void> {
    const a = this.adapter();
    this.busy.set(true);
    this.problem.set(null);
    const settings = Object.fromEntries(
      Object.entries(this.settings)
        .filter(([, v]) => v !== '' && v !== null && v !== undefined)
        .map(([k, v]) => [k, a.settings.find((s) => s.key === k)?.type === 'integer' ? Number(v) : v]),
    );
    const everyMinutes = this.form.trigger === 'schedule' ? Number(this.form.everyMinutes) || null : null;
    try {
      await this.api.save(
        a.id,
        { ...this.form, mappingVersion: Number(this.form.mappingVersion), everyMinutes, settings },
        a.config?.version ?? 0,
      );
      this.saved.emit(`The configuration of ${a.name} was saved.`);
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }

  private blank(): Omit<ConfigInput, 'settings'> {
    return {
      enabled: false,
      trigger: 'event',
      everyMinutes: null,
      mappingVersion: 1,
      transport: '',
      endpointName: '',
    };
  }
}
