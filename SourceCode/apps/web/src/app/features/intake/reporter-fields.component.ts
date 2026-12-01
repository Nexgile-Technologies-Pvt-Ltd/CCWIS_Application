import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IconComponent } from '@ccwis/design/angular';
import { AddressSearchComponent } from '../../shared/address-search.component';
import { CodeLabels } from '../../shared/labels';

/** The reporter as the wizard edits it (CJAMS "Reporter details"); saved through the report PATCH. */
export interface ReporterDraft {
  role: string;
  unknown: boolean;
  anonymous: boolean;
  mandated: boolean;
  acknowledgementLetter: boolean;
  relationship: string;
  title: string;
  givenName: string;
  middleName: string;
  familyName: string;
  organization: string;
  phone: string;
  phoneExt: string;
  email: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  /** Increment 148 (CJAMS reporter "County" list). */
  county: string;
  postalCode: string;
  /** Increment 173 (CJAMS I&R "Refuses to share Zipcode"). */
  zipRefused: boolean;
}

/**
 * Reporter details (increment 87; CJAMS intake Narrative tab). Role and name are needed unless the
 * reporter is unknown or anonymous; the acknowledgement letter is on by default. The draft object is
 * edited in place, and the wizard saves it with the rest of the step.
 */
@Component({
  selector: 'ccwis-reporter-fields',
  imports: [FormsModule, IconComponent, AddressSearchComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let r = reporter();
    @if (variant() === 'requester') {
      <!-- Increment 173 (CJAMS I&R "REQUESTER DETAILS"): only the zip code is required. -->
      <fieldset class="reporter ds-form-section">
        <legend>
          <span class="ds-section-icon" aria-hidden="true"><ds-icon name="person" [size]="18" /></span>
          Requester details
        </legend>
        <div class="ds-field-grid">
          <div class="ds-field">
            <label for="req-given">First name</label>
            <input id="req-given" name="req-given" autocomplete="off" [(ngModel)]="r.givenName" />
          </div>
          <div class="ds-field">
            <label for="req-family">Last name</label>
            <input id="req-family" name="req-family" autocomplete="off" [(ngModel)]="r.familyName" />
          </div>
          <div class="ds-field">
            <label for="req-phone">Call back phone number</label>
            <input id="req-phone" name="req-phone" type="tel" [(ngModel)]="r.phone" />
          </div>
          <div class="ds-field">
            <label for="req-ext">Ext</label>
            <input id="req-ext" name="req-ext" inputmode="numeric" [(ngModel)]="r.phoneExt" />
          </div>
          <div class="ds-field">
            <label for="req-zip"
              >Zip code
              @if (!r.zipRefused) {
                <span class="ds-req">(required)</span>
              }
            </label>
            <input
              id="req-zip"
              name="req-zip"
              inputmode="numeric"
              [(ngModel)]="r.postalCode"
              [disabled]="r.zipRefused"
            />
          </div>
        </div>
        <label class="ds-check"
          ><input type="checkbox" name="req-zip-refused" [(ngModel)]="r.zipRefused" /> Refuses to share zip
          code</label
        >
      </fieldset>
    } @else {
      <!-- Unified pass (U-INTAKE): preferences, identity and contact as titled groups; the fields,
           their order, bindings and show/hide rules are unchanged. -->
      <fieldset class="reporter ds-form-section">
        <legend>
          <span class="ds-section-icon" aria-hidden="true"><ds-icon name="person" [size]="18" /></span>
          Reporter
        </legend>
        <div class="ds-subgroup" role="group" aria-labelledby="rep-prefs-h">
          <p class="ds-subgroup-title" id="rep-prefs-h">Reporter preferences</p>
          <div class="flags ds-check-grid">
            <label class="ds-check"
              ><input type="checkbox" name="rep-unknown" [(ngModel)]="r.unknown" /> Unknown reporter</label
            >
            <!-- Increment 148 (CJAMS): "Anonymous Reporter" only where the purpose offers it (CPS). -->
            @if (anonymousAllowed() || r.anonymous) {
              <label class="ds-check"
                ><input type="checkbox" name="anon" [(ngModel)]="r.anonymous" /> The reporter wants to stay
                anonymous</label
              >
            }
            <label class="ds-check"
              ><input type="checkbox" name="mandated" [(ngModel)]="r.mandated" /> Mandated reporter (receives
              a disposition notice)</label
            >
            <label class="ds-check"
              ><input type="checkbox" name="ack" [(ngModel)]="r.acknowledgementLetter" /> Send an
              acknowledgement letter</label
            >
          </div>
        </div>
        @if (!r.unknown && !r.anonymous) {
          <div class="split">
            <div class="ds-subgroup identity" role="group" aria-labelledby="rep-id-h">
              <p class="ds-subgroup-title" id="rep-id-h">
                <ds-icon name="person" [size]="16" /> Reporter identity
              </p>
              <div class="ds-field-grid">
                <div class="ds-field">
                  <label for="rep-role">Role <span class="ds-req">(required)</span></label>
                  <select id="rep-role" name="rep-role" [(ngModel)]="r.role">
                    <option value="">Choose…</option>
                    @for (o of roles(r.role); track o.key) {
                      <option [value]="o.key">{{ o.label }}</option>
                    }
                  </select>
                </div>
                <div class="ds-field">
                  <!-- CPS-035: an Anonymous reporter role needs no name; the fields stay for a name given. -->
                  <label for="rep-given"
                    >First name
                    <span [class]="r.role === 'anonymous' ? 'ds-muted' : 'ds-req'">{{
                      nameNeed(r.role)
                    }}</span>
                  </label>
                  <input id="rep-given" name="rep-given" autocomplete="off" [(ngModel)]="r.givenName" />
                </div>
                <div class="ds-field">
                  <label for="rep-family"
                    >Last name
                    <span [class]="r.role === 'anonymous' ? 'ds-muted' : 'ds-req'">{{
                      nameNeed(r.role)
                    }}</span>
                  </label>
                  <input id="rep-family" name="rep-family" autocomplete="off" [(ngModel)]="r.familyName" />
                </div>
                <div class="ds-field">
                  <label for="rep-middle">Middle name</label>
                  <input id="rep-middle" name="rep-middle" autocomplete="off" [(ngModel)]="r.middleName" />
                </div>
                <div class="ds-field">
                  <label for="rep-title">Title</label>
                  <input id="rep-title" name="rep-title" [(ngModel)]="r.title" />
                </div>
                <div class="ds-field">
                  <label for="rep-org">Organization</label>
                  <input id="rep-org" name="rep-org" [(ngModel)]="r.organization" />
                </div>
                <div class="ds-field span-all">
                  <label for="rep-rel">Relationship to the child</label>
                  <input id="rep-rel" name="rel" [(ngModel)]="r.relationship" placeholder="e.g. teacher" />
                </div>
              </div>
            </div>
            <div class="ds-subgroup contact" role="group" aria-labelledby="rep-contact-h">
              <p class="ds-subgroup-title" id="rep-contact-h">
                <ds-icon name="phone" [size]="16" /> Contact information
              </p>
              <div class="contact-grid">
                <div class="ds-field">
                  <label for="rep-phone">Phone</label>
                  <input id="rep-phone" name="rep-phone" type="tel" [(ngModel)]="r.phone" />
                </div>
                <div class="ds-field">
                  <label for="rep-ext">Extension</label>
                  <input id="rep-ext" name="rep-ext" inputmode="numeric" [(ngModel)]="r.phoneExt" />
                </div>
                <div class="ds-field email">
                  <label for="rep-email">E-mail</label>
                  <input id="rep-email" name="rep-email" type="email" [(ngModel)]="r.email" />
                </div>
              </div>
            </div>
          </div>
          <details class="address" [open]="!!r.line1">
            <summary>Reporter's address</summary>
            <ccwis-address-search [fill]="r" [countyOptions]="counties()" />
            <div class="ds-field-grid">
              <div class="ds-field">
                <label for="rep-l1">Address line 1</label>
                <input id="rep-l1" name="rep-l1" [(ngModel)]="r.line1" />
              </div>
              <div class="ds-field">
                <label for="rep-l2">Address line 2</label>
                <input id="rep-l2" name="rep-l2" [(ngModel)]="r.line2" />
              </div>
              <div class="ds-field">
                <label for="rep-city">City</label>
                <input id="rep-city" name="rep-city" [(ngModel)]="r.city" />
              </div>
              <div class="ds-field">
                <!-- Increment 148 (CJAMS): State and County are lists. -->
                <label for="rep-state">State</label>
                <select id="rep-state" name="rep-state" [(ngModel)]="r.state">
                  <option value="">Select</option>
                  @if (r.state && !codes.options('us-state').some((o) => o.key === r.state)) {
                    <option [value]="r.state">{{ r.state }}</option>
                  }
                  @for (o of codes.options('us-state'); track o.key) {
                    <option [value]="o.key">{{ o.label }}</option>
                  }
                </select>
              </div>
              <div class="ds-field">
                <label for="rep-county">County</label>
                <select id="rep-county" name="rep-county" [(ngModel)]="r.county">
                  <option value="">Select</option>
                  @if (r.county && !counties().includes(r.county)) {
                    <option [value]="r.county">{{ r.county }}</option>
                  }
                  @for (c of counties(); track c) {
                    <option [value]="c">{{ c }}</option>
                  }
                </select>
              </div>
              <div class="ds-field">
                <label for="rep-zip">ZIP code</label>
                <input id="rep-zip" name="rep-zip" inputmode="numeric" [(ngModel)]="r.postalCode" />
              </div>
            </div>
          </details>
        }
      </fieldset>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .reporter {
      container: reporter / inline-size;
    }
    /* Space between the preferences and the identity/contact groups; inside .split the grid gap
       spaces the two groups (a margin there pushed Contact information below Identity's line). */
    .reporter > .ds-subgroup + .split {
      margin-top: var(--space-4);
    }
    .ds-field-grid {
      --field-min: 10rem;
    }
    /* Identity, then contact below it; side by side once the section is wide enough. */
    .split {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: var(--space-4);
    }
    .contact-grid {
      display: grid;
      grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
      gap: var(--space-3) var(--space-4);
      align-items: end;
    }
    .contact-grid > .ds-field {
      margin: 0;
      min-width: 0;
    }
    .contact-grid > .email {
      grid-column: 1 / -1;
    }
    @container reporter (min-width: 34rem) {
      .contact-grid {
        grid-template-columns: minmax(0, 2fr) minmax(0, 1fr) minmax(0, 3fr);
      }
      .contact-grid > .email {
        grid-column: auto;
      }
    }
    @container reporter (min-width: 50rem) {
      .split {
        grid-template-columns: minmax(0, 1.75fr) minmax(0, 1fr);
        gap: var(--space-5);
      }
      .contact {
        padding-left: var(--space-5);
        border-left: 1px solid var(--line-soft);
      }
      .contact-grid {
        grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
      }
      .contact-grid > .email {
        grid-column: 1 / -1;
      }
    }
    details.address {
      margin-top: var(--space-4);
      border-top: 1px solid var(--line-soft);
      padding-top: var(--space-2);
    }
    details.address > summary {
      cursor: pointer;
      font-weight: 600;
      padding: var(--space-2) 0;
    }
    details.address[open] > summary {
      margin-bottom: var(--space-2);
    }
    fieldset.reporter > .ds-check {
      margin-top: var(--space-3);
    }
  `,
})
export class ReporterFieldsComponent {
  /** CPS-035: an Anonymous reporter role needs no first or last name. */
  protected readonly nameNeed = (role: string) =>
    role === 'anonymous' ? '(optional for an anonymous reporter)' : '(required)';
  protected readonly codes = inject(CodeLabels);
  readonly reporter = input.required<ReporterDraft>();
  /** Increment 148: the purpose offers an anonymous reporter (intake.purpose-fields). */
  readonly anonymousAllowed = input(true);

  /**
   * Increment 181 (video 1.69): where the purpose offers no anonymous reporter (information and
   * referral), "Anonymous reporter" is no reporter Role either (kept only when already chosen).
   */
  protected roles(current: string): readonly { key: string; label: string }[] {
    const all = this.codes.options('reporter-role');
    return this.anonymousAllowed() ? all : all.filter((o) => o.key !== 'anonymous' || o.key === current);
  }
  /** Increment 148: the counties the reporter's County list offers (the agency's jurisdictions). */
  readonly counties = input<readonly string[]>([]);
  /** Increment 173: `requester` shows the CJAMS I&R Requester Details (intake.purpose-fields). */
  readonly variant = input<'reporter' | 'requester'>('reporter');

  constructor() {
    void this.codes.load('reporter-role', 'us-state');
  }
}

/** The PATCH fields for a reporter draft. */
export function reporterPatch(r: ReporterDraft): Record<string, unknown> {
  const named = !r.unknown && !r.anonymous;
  const text = (v: string) => v.trim() || null;
  return {
    reporterRole: named ? text(r.role) : r.anonymous ? 'anonymous' : 'unknown',
    reporterUnknown: r.unknown,
    anonymous: r.anonymous,
    reporterMandated: r.mandated,
    acknowledgementLetter: r.acknowledgementLetter,
    reporterRelationship: named ? text(r.relationship) : null,
    reporterName: named
      ? [r.givenName, r.middleName, r.familyName]
          .map((x) => x.trim())
          .filter(Boolean)
          .join(' ') || null
      : null,
    reporterDetails: named
      ? {
          title: text(r.title),
          givenName: text(r.givenName),
          middleName: text(r.middleName),
          familyName: text(r.familyName),
          organization: text(r.organization),
          phone: text(r.phone),
          phoneExt: text(r.phoneExt),
          email: text(r.email),
          line1: text(r.line1),
          line2: text(r.line2),
          city: text(r.city),
          state: text(r.state),
          county: text(r.county),
          postalCode: r.zipRefused ? null : text(r.postalCode),
          zipRefused: r.zipRefused ? 'yes' : null,
        }
      : null,
  };
}

/** A reporter draft from a saved report. */
export function reporterDraft(r: {
  reporterRole?: string | null;
  reporterUnknown?: boolean;
  anonymous: boolean;
  reporterMandated: boolean;
  acknowledgementLetter?: boolean;
  reporterRelationship: string | null;
  reporterName: string | null;
  reporterDetails?: Readonly<Record<string, string | null>> | null;
}): ReporterDraft {
  const d = r.reporterDetails ?? {};
  const s = (k: string) => d[k] ?? '';
  // Reports from before increment 87 have only a display name: it becomes the first name.
  // CPS-035: an "Anonymous reporter" Role chosen from the list (flag off) is kept on reload.
  const legacy = !r.reporterDetails && r.reporterName ? r.reporterName : '';
  return {
    role: r.anonymous || r.reporterUnknown || r.reporterRole === 'unknown' ? '' : (r.reporterRole ?? ''),
    unknown: r.reporterUnknown ?? false,
    anonymous: r.anonymous,
    mandated: r.reporterMandated,
    acknowledgementLetter: r.acknowledgementLetter ?? true,
    relationship: r.reporterRelationship ?? '',
    title: s('title'),
    givenName: s('givenName') || legacy,
    middleName: s('middleName'),
    familyName: s('familyName'),
    organization: s('organization'),
    phone: s('phone'),
    phoneExt: s('phoneExt'),
    email: s('email'),
    line1: s('line1'),
    line2: s('line2'),
    city: s('city'),
    state: s('state'),
    county: s('county'),
    postalCode: s('postalCode'),
    zipRefused: s('zipRefused') === 'yes',
  };
}
