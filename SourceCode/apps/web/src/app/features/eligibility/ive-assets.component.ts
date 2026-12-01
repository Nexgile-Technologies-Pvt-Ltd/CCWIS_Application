import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AddressSearchComponent } from '../../shared/address-search.component';
import { CodeLabels } from '../../shared/labels';

import { IconComponent } from '@ccwis/design/angular';
/** An asset row being edited; amounts in dollars on the screen, cents in the API. */
export interface AssetDraft {
  type: string;
  verification: string;
  startOn: string;
  endOn: string;
  marketValue: number | null;
  faceValue: number | null;
  amountOwed: number | null;
  disregard: string;
  locationName: string;
  note: string;
  // Increment 183 (FD 11 img5): account, beneficiary, address; the entry stamp is the server's.
  accountNumber: string;
  beneficiary: string;
  address1: string;
  address2: string;
  city: string;
  state: string;
  county: string;
  zip: string;
  enteredOn: string;
  enteredBy: string;
}

const TEXT = ['accountNumber', 'beneficiary', 'address1', 'address2', 'city', 'county'] as const;
/** The increment 183 asset fields as the API takes them (empty → null). */
export const assetExtra = (a: AssetDraft) => ({
  ...Object.fromEntries(TEXT.map((k) => [k, a[k].trim() || null])),
  state: a.state || null,
  zip: a.zip.trim() || null,
  enteredOn: a.enteredOn || null,
  enteredBy: a.enteredBy || null,
});

export const newAsset = (): AssetDraft => ({
  type: '',
  verification: '',
  startOn: '',
  endOn: '',
  marketValue: null,
  faceValue: null,
  amountOwed: null,
  disregard: '',
  locationName: '',
  note: '',
  accountNumber: '',
  beneficiary: '',
  address1: '',
  address2: '',
  city: '',
  state: '',
  county: '',
  zip: '',
  enteredOn: '',
  enteredBy: '',
});

/**
 * A household member's assets on the IV-E Income Summary (increment 170; CJAMS Finance › Assets,
 * FD 11 img5): Asset Type and Verification required; market value less the amount owed counts
 * toward the asset allowance unless disregarded. Value lists are agency code tables.
 */
@Component({
  selector: 'ccwis-ive-assets',
  imports: [IconComponent, FormsModule, AddressSearchComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './ive-page.component.css',
  template: `
    @for (a of assets(); track $index; let j = $index) {
      <fieldset class="member">
        <legend>Asset {{ j + 1 }}</legend>
        <p class="ds-muted">
          Entered By: {{ a.enteredBy || 'you, on save' }} · Entry Date: {{ a.enteredOn || 'on save' }}
        </p>
        <div class="inline">
          <div class="ds-field">
            <label [for]="id + j + '-t'">Asset Type <span class="ds-req">(required)</span></label>
            <select [id]="id + j + '-t'" [(ngModel)]="a.type" [ngModelOptions]="{ standalone: true }">
              <option value="">Choose…</option>
              @for (o of codes.options('ive-asset-type'); track o.key) {
                <option [value]="o.key">{{ o.label }}</option>
              }
            </select>
          </div>
          <div class="ds-field">
            <label [for]="id + j + '-v'">Verification <span class="ds-req">(required)</span></label>
            <select [id]="id + j + '-v'" [(ngModel)]="a.verification" [ngModelOptions]="{ standalone: true }">
              <option value="">Choose…</option>
              @for (o of codes.options('ive-income-verification'); track o.key) {
                <option [value]="o.key">{{ o.label }}</option>
              }
            </select>
          </div>
          <div class="ds-field">
            <label [for]="id + j + '-s'">Start Date</label>
            <input
              [id]="id + j + '-s'"
              type="date"
              [(ngModel)]="a.startOn"
              [ngModelOptions]="{ standalone: true }"
            />
          </div>
          <div class="ds-field">
            <label [for]="id + j + '-e'">End Date</label>
            <input
              [id]="id + j + '-e'"
              type="date"
              [(ngModel)]="a.endOn"
              [ngModelOptions]="{ standalone: true }"
            />
          </div>
        </div>
        <div class="inline">
          <div class="ds-field">
            <label [for]="id + j + '-m'">Market Value (dollars)</label>
            <input
              [id]="id + j + '-m'"
              type="number"
              min="0"
              step="0.01"
              [(ngModel)]="a.marketValue"
              [ngModelOptions]="{ standalone: true }"
            />
          </div>
          <div class="ds-field">
            <label [for]="id + j + '-f'">Face Value (dollars)</label>
            <input
              [id]="id + j + '-f'"
              type="number"
              min="0"
              step="0.01"
              [(ngModel)]="a.faceValue"
              [ngModelOptions]="{ standalone: true }"
            />
          </div>
          <div class="ds-field">
            <label [for]="id + j + '-o'">Amount Owed (dollars)</label>
            <input
              [id]="id + j + '-o'"
              type="number"
              min="0"
              step="0.01"
              [(ngModel)]="a.amountOwed"
              [ngModelOptions]="{ standalone: true }"
            />
          </div>
          <div class="ds-field">
            <label [for]="id + j + '-d'">Disregard</label>
            <select [id]="id + j + '-d'" [(ngModel)]="a.disregard" [ngModelOptions]="{ standalone: true }">
              <option value="">None</option>
              @for (o of codes.options('ive-income-disregard'); track o.key) {
                <option [value]="o.key">{{ o.label }}</option>
              }
            </select>
          </div>
        </div>
        <div class="inline">
          <div class="ds-field">
            <label [for]="id + j + '-l'">Location Name</label>
            <input
              [id]="id + j + '-l'"
              maxlength="200"
              [(ngModel)]="a.locationName"
              [ngModelOptions]="{ standalone: true }"
            />
          </div>
          <div class="ds-field">
            <label [for]="id + j + '-n'">Note</label>
            <input
              [id]="id + j + '-n'"
              maxlength="500"
              [(ngModel)]="a.note"
              [ngModelOptions]="{ standalone: true }"
            />
          </div>
        </div>
        <div class="inline">
          <div class="ds-field">
            <label [for]="id + j + '-accountNumber'">Account Number</label>
            <input
              [id]="id + j + '-accountNumber'"
              maxlength="40"
              [(ngModel)]="a.accountNumber"
              [ngModelOptions]="{ standalone: true }"
            />
          </div>
          <div class="ds-field">
            <label [for]="id + j + '-beneficiary'">Asset Beneficiary</label>
            <input
              [id]="id + j + '-beneficiary'"
              maxlength="200"
              [(ngModel)]="a.beneficiary"
              [ngModelOptions]="{ standalone: true }"
            />
          </div>
          <!-- Address lookup: the chosen address fills this asset's address fields. -->
          <ccwis-address-search
            class="span-all"
            label="Search for the asset's address"
            [fill]="a"
            [fields]="{
              line1: 'address1',
              city: 'city',
              state: 'state',
              county: 'county',
              postalCode: 'zip',
            }"
          />
          <div class="ds-field">
            <label [for]="id + j + '-address1'">Address1</label>
            <input
              [id]="id + j + '-address1'"
              maxlength="200"
              [(ngModel)]="a.address1"
              [ngModelOptions]="{ standalone: true }"
            />
          </div>
          <div class="ds-field">
            <label [for]="id + j + '-address2'">Address2</label>
            <input
              [id]="id + j + '-address2'"
              maxlength="200"
              [(ngModel)]="a.address2"
              [ngModelOptions]="{ standalone: true }"
            />
          </div>
        </div>
        <div class="inline">
          <div class="ds-field">
            <label [for]="id + j + '-city'">City</label>
            <input
              [id]="id + j + '-city'"
              maxlength="100"
              [(ngModel)]="a.city"
              [ngModelOptions]="{ standalone: true }"
            />
          </div>
          <div class="ds-field">
            <label [for]="id + j + '-state'">State</label>
            <select [id]="id + j + '-state'" [(ngModel)]="a.state" [ngModelOptions]="{ standalone: true }">
              <option value="">Choose…</option>
              @for (o of codes.options('us-state'); track o.key) {
                <option [value]="o.key">{{ o.label }}</option>
              }
            </select>
          </div>
          <div class="ds-field">
            <label [for]="id + j + '-county'">County</label>
            <input
              [id]="id + j + '-county'"
              maxlength="100"
              [(ngModel)]="a.county"
              [ngModelOptions]="{ standalone: true }"
            />
          </div>
          <div class="ds-field">
            <label [for]="id + j + '-zip'">Zipcode</label>
            <input
              [id]="id + j + '-zip'"
              maxlength="10"
              inputmode="numeric"
              [(ngModel)]="a.zip"
              [ngModelOptions]="{ standalone: true }"
            />
          </div>
          <button type="button" class="ds-btn danger" (click)="assets().splice(j, 1)">
            Remove the asset
          </button>
        </div>
      </fieldset>
    }
    <button type="button" class="ds-btn" (click)="assets().push(blank())">
      <ds-icon name="add" [size]="18" /> Add an asset
    </button>
  `,
})
export class IveAssetsComponent {
  protected readonly codes = inject(CodeLabels);
  /** The member's asset rows, edited in place. */
  readonly assets = input.required<AssetDraft[]>();
  /** A prefix that keeps the ids unique per member. */
  readonly prefix = input.required<string>();
  protected get id(): string {
    return `${this.prefix()}-as-`;
  }
  protected readonly blank = newAsset;
}
