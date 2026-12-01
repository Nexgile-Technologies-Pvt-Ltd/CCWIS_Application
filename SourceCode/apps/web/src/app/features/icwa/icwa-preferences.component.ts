import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlertComponent, IconComponent, StatusChipComponent } from '@ccwis/design/angular';
import type { MifpaView, Preference } from './icwa-court-types';
import { IcwaWork } from './icwa-work';

const TABLE: Record<string, string> = {
  temporary: 'icwa-preference-temporary',
  permanency: 'icwa-preference-permanency',
};

/**
 * Placement preferences (increment 179; M2 `mn-icwa-placement-preferences`; 25 U.S.C. 1915; Minn.
 * Stat. 260.773): the order applied to each placement (the state's or the tribe's own), the
 * category and its rank, the diligent search below the first preference, a deviation with its
 * ground of good cause and the court's finding, and the tribe's input.
 */
@Component({
  selector: 'ccwis-icwa-preferences',
  imports: [IconComponent, FormsModule, AlertComponent, StatusChipComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="transfer" [attr.aria-labelledby]="'pp-h-' + childId()">
      <h4 class="h4" [id]="'pp-h-' + childId()">Placement preferences</h4>
      @if (problem(); as p) {
        <ds-alert type="error" heading="That did not work" [reference]="p.reference">
          @for (d of p.details; track $index) {
            <p>{{ d.message }}</p>
          } @empty {
            <p>{{ p.message }}</p>
          }
        </ds-alert>
      }
      @for (r of items(); track r.id) {
        <article class="episode" [attr.aria-labelledby]="'ppr-' + r.id">
          <p [id]="'ppr-' + r.id">
            <strong>Placement of {{ date(r.placedOn) }}</strong> ·
            {{ codes.label(table(r.proceeding), r.category) }}
            {{ r.orderSource === 'tribe' ? "(the tribe's order)" : '' }}
            <ds-status-chip
              [label]="r.deviation ? 'Deviation' : r.rank === 1 ? 'First preference' : 'Preference ' + r.rank"
              [tone]="r.deviation ? 'warning' : 'success'"
            />
          </p>
          @if (r.deviation) {
            <p class="ds-muted">
              Good cause: {{ codes.label('preference-good-cause', r.goodCause!) }} ·
              {{ r.courtFindingOn ? 'court finding ' + date(r.courtFindingOn) : 'no court finding yet' }}
            </p>
          }
          <p class="ds-muted">
            Tribe:
            {{
              r.tribalInput
                ? codes.label('tribal-placement-input', r.tribalInput) + ' (' + date(r.tribalInputOn!) + ')'
                : 'no input recorded'
            }}
          </p>
          @if (canWork()) {
            @let f = formFor(r);
            @if (r.deviation && !r.courtFindingOn) {
              <form class="inline" (ngSubmit)="finding(r)">
                <div class="ds-field">
                  <label [for]="'ppf-' + r.id">Court found good cause on</label>
                  <input
                    [id]="'ppf-' + r.id"
                    type="date"
                    name="found"
                    [max]="today"
                    [(ngModel)]="f.findingOn"
                  />
                </div>
                <button type="submit" class="ds-btn small" [disabled]="busy() || !f.findingOn">
                  Record the finding
                </button>
              </form>
            }
            @if (!r.tribalInput) {
              <form class="inline" (ngSubmit)="tribal(r)">
                <div class="ds-field">
                  <label [for]="'ppt-' + r.id">The tribe's input</label>
                  <select [id]="'ppt-' + r.id" name="input" [(ngModel)]="f.input">
                    <option value="">Choose…</option>
                    @for (o of codes.options('tribal-placement-input'); track o.key) {
                      <option [value]="o.key">{{ o.label }}</option>
                    }
                  </select>
                </div>
                <div class="ds-field">
                  <label [for]="'ppd-' + r.id">Given on</label>
                  <input
                    [id]="'ppd-' + r.id"
                    type="date"
                    name="inputOn"
                    [max]="today"
                    [(ngModel)]="f.inputOn"
                  />
                </div>
                <button type="submit" class="ds-btn small" [disabled]="busy() || !f.input || !f.inputOn">
                  Record the tribe's input
                </button>
              </form>
            }
          }
        </article>
      } @empty {
        <p class="ds-muted">No placement preference recorded.</p>
      }
      @if (canWork()) {
        <form class="sub" (ngSubmit)="record()">
          <fieldset class="ds-form-panel ds-form-group">
            <legend>
              <ds-icon name="location_on" [size]="20" />Record the preference applied to a placement
            </legend>
            <fieldset class="ds-form-group" data-fg="off">
              <legend><ds-icon name="location_on" [size]="20" />Placement</legend>
              <div class="ds-field">
                <label [for]="'pp-on-' + childId()">Placement date</label>
                <input
                  [id]="'pp-on-' + childId()"
                  type="date"
                  name="on"
                  [max]="today"
                  [(ngModel)]="d.placedOn"
                />
              </div>
              <div class="ds-field">
                <label [for]="'pp-k-' + childId()">Kind of placement</label>
                <select [id]="'pp-k-' + childId()" name="proceeding" [(ngModel)]="d.proceeding">
                  <option value="temporary">Foster care or preadoptive (subd. 3)</option>
                  <option value="permanency">Adoptive or other permanency (subd. 4)</option>
                </select>
              </div>
              <label class="ds-check"
                ><input type="checkbox" name="tribe" [(ngModel)]="d.tribeOrder" /> The tribe has its own order
                by resolution; the category is first in it</label
              >
            </fieldset>
            <fieldset class="ds-form-group" data-fg="off">
              <legend><ds-icon name="account_balance" [size]="20" />Preference and search</legend>
              <div class="ds-field">
                <label [for]="'pp-c-' + childId()">Preference category</label>
                <select [id]="'pp-c-' + childId()" name="category" [(ngModel)]="d.category">
                  <option value="">Choose…</option>
                  @for (o of codes.options(table(d.proceeding)); track o.key) {
                    <option [value]="o.key">{{ o.label }}</option>
                  }
                </select>
              </div>
              <div class="ds-field">
                <label [for]="'pp-s-' + childId()">Diligent search documented on</label>
                <input
                  [id]="'pp-s-' + childId()"
                  type="date"
                  name="search"
                  [max]="today"
                  [(ngModel)]="d.searchOn"
                />
              </div>
              <label class="ds-check"
                ><input type="checkbox" name="extended" [(ngModel)]="d.extended" /> Extended family
                considered</label
              >
              <label class="ds-check"
                ><input type="checkbox" name="tribalHome" [(ngModel)]="d.tribalHome" /> Tribal licensed home
                considered</label
              >
              <label class="ds-check"
                ><input type="checkbox" name="pref" [(ngModel)]="d.preference" /> The child's or parent's
                preference considered</label
              >
              <label class="ds-check"
                ><input type="checkbox" name="higher" [(ngModel)]="d.higher" /> A higher preference was
                available and not used</label
              >
              <div class="ds-field">
                <label [for]="'pp-g-' + childId()">Good cause to depart (when it is a deviation)</label>
                <select [id]="'pp-g-' + childId()" name="cause" [(ngModel)]="d.goodCause">
                  <option value="">None</option>
                  @for (o of codes.options('preference-good-cause'); track o.key) {
                    <option [value]="o.key">{{ o.label }}</option>
                  }
                </select>
              </div>
            </fieldset>
            <button type="submit" class="ds-btn" [disabled]="busy() || !d.placedOn || !d.category">
              Record the preference
            </button>
          </fieldset>
        </form>
      }
    </section>
  `,
  styleUrl: './icwa.css',
})
export class IcwaPreferencesComponent extends IcwaWork {
  protected readonly items = signal<Preference[]>([]);
  protected readonly table = (proceeding: string) => TABLE[proceeding] ?? TABLE['temporary']!;
  protected d = this.blank();
  protected forms: Record<string, { findingOn: string; input: string; inputOn: string }> = {};

  protected async load(): Promise<void> {
    const v = await this.api.icwaGet<MifpaView>(`children/${this.childId()}/mifpa`);
    this.items.set(v.preferences.filter((p) => p.caseId === this.caseId()));
  }

  protected formFor(r: Preference) {
    return (this.forms[r.id] ??= { findingOn: '', input: '', inputOn: '' });
  }

  protected record = () =>
    this.run(async () => {
      const d = this.d;
      await this.api.icwaPost(`children/${this.childId()}/placement-preferences`, {
        caseId: this.caseId(),
        placedOn: d.placedOn,
        proceeding: d.proceeding,
        orderSource: d.tribeOrder ? 'tribe' : 'state',
        ...(d.tribeOrder ? { tribeOrder: [d.category] } : {}),
        category: d.category,
        ...(d.searchOn ? { searchOn: d.searchOn } : {}),
        extendedFamilyConsidered: d.extended,
        tribalHomeConsidered: d.tribalHome,
        preferenceConsidered: d.preference,
        higherAvailable: d.higher,
        ...(d.goodCause ? { goodCause: d.goodCause } : {}),
      });
      this.d = this.blank();
      return 'Placement preference recorded.';
    });

  protected finding = (r: Preference) =>
    this.run(async () => {
      await this.api.icwaPut(
        `placement-preferences/${r.id}/finding`,
        { courtFindingOn: this.formFor(r).findingOn },
        r.version,
      );
      delete this.forms[r.id];
      return 'Court finding recorded.';
    });

  protected tribal = (r: Preference) =>
    this.run(async () => {
      const f = this.formFor(r);
      await this.api.icwaPut(
        `placement-preferences/${r.id}/tribal-input`,
        { tribalInput: f.input, tribalInputOn: f.inputOn },
        r.version,
      );
      delete this.forms[r.id];
      return "The tribe's input recorded.";
    });

  private blank() {
    return {
      placedOn: '',
      proceeding: 'temporary',
      tribeOrder: false,
      category: '',
      searchOn: '',
      extended: false,
      tribalHome: false,
      preference: false,
      higher: false,
      goodCause: '',
    };
  }
}
