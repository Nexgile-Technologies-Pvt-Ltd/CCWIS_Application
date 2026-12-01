import { ChangeDetectionStrategy, Component, inject, input, type OnInit, signal } from '@angular/core';
import {
  AlertComponent,
  BreadcrumbComponent,
  IconComponent,
  RecordHeaderComponent,
  RecordLayoutComponent,
  SectionMenuComponent,
  type SectionMenuGroup,
  shortDateTime,
  StatusChipComponent,
} from '@ccwis/design/angular';
import { UiSettings } from '../../core/ui-settings.service';
import { GlanceRailComponent } from '../../shared/glance-rail.component';
import { certificateGlance } from './certificate-glance';
import type { Certificate } from './certificate.types';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';

/**
 * The signature certificate of an executed envelope (increment 76, Q70-1), laid out to print for
 * court: the document and its SHA-256 hash (re-verified as the page is produced), the case and child,
 * each signature with method, identity check, attestation, time and the hash signed, and the
 * execution. The app's header and navigation do not print.
 */
@Component({
  selector: 'ccwis-signature-certificate',
  imports: [
    AlertComponent,
    BreadcrumbComponent,
    IconComponent,
    RecordHeaderComponent,
    RecordLayoutComponent,
    SectionMenuComponent,
    StatusChipComponent,
    GlanceRailComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (problem(); as p) {
      <ds-alert type="error" heading="The certificate is not available" [reference]="p.reference">
        <p>{{ p.message }}</p>
      </ds-alert>
    }
    @if (cert(); as c) {
      <!-- Increment 259 (look kit): the breadcrumb (not printed), then the header card with the orange
           accent. The header is the certificate's title and facts, so it prints for court. -->
      <ds-breadcrumb
        class="no-print"
        [crumbs]="[
          { label: 'Workspace', link: '/app/home' },
          { label: 'Service cases', link: '/app/casework' },
          { label: 'Signature certificate' },
        ]"
      />
      <ds-record-header
        accent="highlight"
        title="Certificate of electronic signature"
        [subtitle]="'Envelope ' + c.envelopeId"
        [meta]="[
          { label: 'Case', value: c.caseNumber },
          { label: 'Executed', value: when(c.executedAt) },
          { label: 'Signatures', value: '' + c.signers.length },
        ]"
      >
        <ng-container eyebrow>
          <ds-status-chip
            [label]="c.document.unchanged ? 'Document unchanged' : 'Document changed'"
            [tone]="c.document.unchanged ? 'success' : 'error'"
          />
        </ng-container>
        <button type="button" class="ds-btn accent no-print" (click)="print()">
          <ds-icon name="print" [size]="18" /> Print the certificate
        </button>
      </ds-record-header>
      <!-- Increment 196: the certificate in the middle, a rail of its signers and events on the right
           (not printed). Increment 259: the numbered section menu on the left (not printed). -->
      <ds-record-layout railLabel="Certificate at a glance" [menu]="ui.sectionMenu()">
        <ds-section-menu
          sectionMenu
          class="no-print"
          mode="links"
          label="Certificate sections"
          [numbered]="true"
          [groups]="menu"
          [orientation]="ui.sectionMenu()"
        />
        <ccwis-glance-rail
          rail
          class="no-print"
          label="Certificate at a glance"
          [figures]="glance.figures(c)"
          [alerts]="glance.alerts(c)"
          [people]="glance.people(c)"
          peopleHeading="Signers"
          [activity]="glance.activity(c)"
        />
        <article class="certificate">
          @if (!c.document.unchanged) {
            <ds-alert type="error" heading="The stored document no longer matches its hash">
              <p>The file was changed after signing. This certificate does not attest the current file.</p>
            </ds-alert>
          }
          <section class="ds-card ds-banded" aria-labelledby="cert-doc-h">
            <header><h2 id="cert-doc-h">Document and execution</h2></header>
            <div class="ds-card-body">
              <div class="ds-detail-groups">
                <section class="ds-detail-group">
                  <h3><ds-icon name="file_present" [size]="20" />Document</h3>
                  <dl class="ds-dl">
                    <dt>Envelope</dt>
                    <dd>{{ c.title }}</dd>
                    <dt>Document</dt>
                    <dd>{{ c.document.title }}</dd>
                    <dt>Document SHA-256</dt>
                    <dd class="hash">{{ c.document.sha256 }}</dd>
                    <dt>File checked now</dt>
                    <dd>{{ c.document.unchanged ? 'Unchanged since the envelope was made' : 'Changed' }}</dd>
                  </dl>
                </section>
                <section class="ds-detail-group">
                  <h3><ds-icon name="folder" [size]="20" />Case</h3>
                  <dl class="ds-dl">
                    <dt>Case</dt>
                    <dd>{{ c.caseNumber }}</dd>
                    <dt>Child</dt>
                    <dd>{{ c.child ? c.child.name + ' (' + c.child.personNumber + ')' : 'Not known' }}</dd>
                  </dl>
                </section>
                <section class="ds-detail-group">
                  <h3><ds-icon name="event" [size]="20" />Dates</h3>
                  <dl class="ds-dl">
                    <dt>Sent for signature</dt>
                    <dd>{{ c.sentAt ? when(c.sentAt) : '' }}</dd>
                    <dt>Executed</dt>
                    <dd>{{ when(c.executedAt) }} by {{ c.executedBy }}</dd>
                  </dl>
                </section>
              </div>
            </div>
          </section>
          <section class="ds-card ds-banded" aria-labelledby="cert-sig-h">
            <header><h2 id="cert-sig-h">Signatures</h2></header>
            <div class="ds-card-body">
              <ol class="signers">
                @for (s of c.signers; track s.position) {
                  <li>
                    <h3>{{ s.name }} · {{ s.role }}</h3>
                    <div class="ds-detail-groups">
                      <section class="ds-detail-group">
                        <h4><ds-icon name="edit" [size]="20" />Signature</h4>
                        <dl class="ds-dl">
                          <dt>Signed</dt>
                          <dd>{{ s.signedAt ? when(s.signedAt) : s.status }}</dd>
                          <dt>Method</dt>
                          <dd>
                            {{ s.method === 'drawn' ? 'Drawn signature' : 'Typed name' }}: {{ s.typedName }}
                          </dd>
                          <dt>Hash signed</dt>
                          <dd class="hash">
                            {{ s.signedSha256 }}
                            {{ s.hashMatches ? '(matches the document)' : '(does not match)' }}
                          </dd>
                        </dl>
                      </section>
                      <section class="ds-detail-group">
                        <h4><ds-icon name="verified_user" [size]="20" />Identity</h4>
                        <dl class="ds-dl">
                          <dt>Identity checked by</dt>
                          <dd>{{ s.identityCheck }}</dd>
                          <dt>Attestation</dt>
                          <dd>{{ s.attested ? 'Signer attested the signature is theirs' : 'None' }}</dd>
                          <dt>Captured in person by</dt>
                          <dd>{{ s.capturedBy }}</dd>
                        </dl>
                      </section>
                    </div>
                    @if (s.drawnImage) {
                      <img class="drawn" [src]="s.drawnImage" [alt]="'Drawn signature of ' + s.name" />
                    }
                  </li>
                }
              </ol>
            </div>
          </section>
          <p class="issued">Issued {{ when(c.issuedAt) }} by {{ c.issuedBy }}. Synthetic data only.</p>
        </article>
      </ds-record-layout>
    }
  `,
  styles: `
    ds-record-layout {
      display: block;
      margin-top: var(--density-gap);
    }
    .certificate {
      max-width: 48rem;
      display: flex;
      flex-direction: column;
      gap: var(--density-gap);
    }
    .issued {
      color: var(--muted);
    }
    .hash {
      font-family: var(--mono);
      overflow-wrap: anywhere;
    }
    .signers {
      padding-left: 1.25rem;
    }
    .drawn {
      max-width: 18rem;
      border: 1px solid var(--border);
      background: var(--bg);
    }
    @media print {
      /* Increment 196: the rail does not print; the certificate takes the full width. */
      :host ::ng-deep ds-record-layout .frame {
        display: block;
      }
      :host ::ng-deep ds-record-layout .rail-toggle {
        display: none;
      }
      .certificate {
        max-width: none;
      }
      .signers li {
        break-inside: avoid;
      }
    }
  `,
})
export class SignatureCertificateComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  readonly id = input.required<string>();
  protected readonly cert = signal<Certificate | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly when = shortDateTime;
  protected readonly glance = certificateGlance;
  /** Increment 259 (look kit): the numbered section menu (the user's page-menu setting). */
  protected readonly ui = inject(UiSettings);
  protected readonly menu: SectionMenuGroup[] = [
    {
      items: [
        { id: 'cert-doc-h', label: 'Document and execution', icon: 'file_present' },
        { id: 'cert-sig-h', label: 'Signatures', icon: 'verified_user' },
      ],
    },
  ];

  async ngOnInit(): Promise<void> {
    try {
      this.cert.set(await this.api.esignGet<Certificate>(`envelopes/${this.id()}/certificate`));
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected print(): void {
    window.print();
  }
}
