import { ChangeDetectionStrategy, Component, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlertComponent, IconComponent, StatusChipComponent } from '@ccwis/design/angular';
import type { Consent, MifpaView, Witness } from './icwa-court-types';
import { IcwaWork } from './icwa-work';

/**
 * Qualified expert witnesses and voluntary consent (increment 179; M2 `mn-icwa-qew`,
 * `icwa-voluntary-consent`; Minn. Stat. 260.771 subd. 6; 25 CFR 23.122; 25 U.S.C. 1913; 25 CFR
 * 23.125–23.128). The expert designated by the tribe first, otherwise the diligent efforts; the
 * testimony per proceeding. Consent before a judge, explained in a language the parent understood,
 * at least 10 days after the birth; withdrawn at any time for foster care, until the final decree
 * for termination or adoption.
 */
@Component({
  selector: 'ccwis-icwa-court-records',
  imports: [IconComponent, FormsModule, AlertComponent, StatusChipComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="transfer" [attr.aria-labelledby]="'qw-h-' + childId()">
      <h4 class="h4" [id]="'qw-h-' + childId()">Qualified expert witnesses and voluntary consent</h4>
      @if (problem(); as p) {
        <ds-alert type="error" heading="That did not work" [reference]="p.reference">
          @for (d of p.details; track $index) {
            <p>{{ d.message }}</p>
          } @empty {
            <p>{{ p.message }}</p>
          }
        </ds-alert>
      }
      <ul class="list" aria-label="Expert witnesses">
        @for (w of witnesses(); track w.id) {
          <li>
            <strong>{{ w.fullName }}</strong> · {{ codes.label('qew-qualification', w.qualification) }} ·
            {{ codes.label('qew-proceeding', w.proceeding) }}
            <ds-status-chip
              [label]="
                w.exceptionReason
                  ? 'Not needed'
                  : w.testimonyOn
                    ? 'Testified ' + date(w.testimonyOn)
                    : 'Testimony due'
              "
              [tone]="w.exceptionReason || w.testimonyOn ? 'success' : 'info'"
            />
            @if (canWork() && !w.testimonyOn && !w.exceptionReason) {
              @let f = testimonyFor(w);
              <form class="inline" (ngSubmit)="testimony(w)">
                <div class="ds-field">
                  <label [for]="'qwt-' + w.id">Testified on</label>
                  <input [id]="'qwt-' + w.id" type="date" name="on" [max]="today" [(ngModel)]="f.on" />
                </div>
                <div class="ds-field">
                  <label [for]="'qws-' + w.id">Testimony summary</label>
                  <input [id]="'qws-' + w.id" name="summary" maxlength="4000" [(ngModel)]="f.summary" />
                </div>
                <button
                  type="submit"
                  class="ds-btn small"
                  [disabled]="busy() || !f.on || f.summary.trim().length < 5"
                >
                  Record the testimony
                </button>
              </form>
            }
          </li>
        } @empty {
          <li class="ds-muted">No expert witness recorded.</li>
        }
      </ul>
      <ul class="list" aria-label="Voluntary consents">
        @for (c of consents(); track c.id) {
          <li>
            {{ codes.label('consent-type', c.consentType) }} · {{ codes.label('consent-by', c.consentBy) }} ·
            {{ date(c.consentOn) }} before {{ c.judge }}
            <ds-status-chip
              [label]="c.status === 'withdrawn' ? 'Withdrawn ' + date(c.withdrawnOn!) : 'In force'"
              [tone]="c.status === 'withdrawn' ? 'neutral' : 'success'"
            />
            @if (canWork() && c.status === 'executed') {
              @let f = withdrawalFor(c);
              <form class="inline" (ngSubmit)="withdraw(c)">
                <div class="ds-field">
                  <label [for]="'cw-' + c.id">Withdrawn on</label>
                  <input [id]="'cw-' + c.id" type="date" name="withdrawn" [max]="today" [(ngModel)]="f.on" />
                </div>
                <button type="submit" class="ds-btn small" [disabled]="busy() || !f.on">
                  Record the withdrawal
                </button>
              </form>
            }
          </li>
        } @empty {
          <li class="ds-muted">No voluntary consent recorded.</li>
        }
      </ul>
      @if (canWork()) {
        <form class="sub" (ngSubmit)="addWitness()">
          <fieldset class="ds-form-panel ds-form-group">
            <legend><ds-icon name="account_balance" [size]="20" />Add a qualified expert witness</legend>
            <div class="ds-field">
              <label [for]="'qw-n-' + childId()">Full name</label>
              <input [id]="'qw-n-' + childId()" name="name" maxlength="200" [(ngModel)]="w.fullName" />
            </div>
            <div class="ds-field">
              <label [for]="'qw-q-' + childId()">Qualification</label>
              <select [id]="'qw-q-' + childId()" name="qualification" [(ngModel)]="w.qualification">
                <option value="">Choose…</option>
                @for (o of codes.options('qew-qualification'); track o.key) {
                  <option [value]="o.key">{{ o.label }}</option>
                }
              </select>
            </div>
            @if (w.qualification && w.qualification !== 'tribe-designated') {
              <div class="ds-field">
                <label [for]="'qw-e-' + childId()"
                  >Diligent efforts to find an expert designated by the tribe</label
                >
                <textarea
                  [id]="'qw-e-' + childId()"
                  name="efforts"
                  rows="2"
                  maxlength="2000"
                  [(ngModel)]="w.diligentEfforts"
                ></textarea>
              </div>
            }
            <div class="ds-field">
              <label [for]="'qw-p-' + childId()">Proceeding</label>
              <select [id]="'qw-p-' + childId()" name="proceeding" [(ngModel)]="w.proceeding">
                <option value="">Choose…</option>
                @for (o of codes.options('qew-proceeding'); track o.key) {
                  <option [value]="o.key">{{ o.label }}</option>
                }
              </select>
            </div>
            <label class="ds-check"
              ><input type="checkbox" name="notCaseworker" [(ngModel)]="w.notAssignedCaseworker" /> Not the
              caseworker regularly assigned to the child</label
            >
            <button
              type="submit"
              class="ds-btn"
              [disabled]="
                busy() ||
                w.fullName.trim().length < 2 ||
                !w.qualification ||
                !w.proceeding ||
                !w.notAssignedCaseworker
              "
            >
              <ds-icon name="add" [size]="18" /> Add the witness
            </button>
          </fieldset>
        </form>
        <form class="sub" (ngSubmit)="addConsent()">
          <fieldset class="ds-form-panel ds-form-group">
            <legend><ds-icon name="account_balance" [size]="20" />Record a voluntary consent</legend>
            <div class="ds-field">
              <label [for]="'vc-p-' + childId()">Who consented</label>
              <select [id]="'vc-p-' + childId()" name="person" [(ngModel)]="c.personId">
                <option value="">Choose…</option>
                @for (m of adults(); track m.id) {
                  <option [value]="m.id">{{ m.name }}</option>
                }
              </select>
            </div>
            <div class="ds-field">
              <label [for]="'vc-b-' + childId()">As</label>
              <select [id]="'vc-b-' + childId()" name="by" [(ngModel)]="c.consentBy">
                @for (o of codes.options('consent-by'); track o.key) {
                  <option [value]="o.key">{{ o.label }}</option>
                }
              </select>
            </div>
            <div class="ds-field">
              <label [for]="'vc-t-' + childId()">Consent to</label>
              <select [id]="'vc-t-' + childId()" name="type" [(ngModel)]="c.consentType">
                <option value="">Choose…</option>
                @for (o of codes.options('consent-type'); track o.key) {
                  <option [value]="o.key">{{ o.label }}</option>
                }
              </select>
            </div>
            <div class="ds-field">
              <label [for]="'vc-o-' + childId()">Consent date</label>
              <input
                [id]="'vc-o-' + childId()"
                type="date"
                name="on"
                [max]="today"
                [(ngModel)]="c.consentOn"
              />
            </div>
            <div class="ds-field">
              <label [for]="'vc-j-' + childId()">Judge who certified it</label>
              <input [id]="'vc-j-' + childId()" name="judge" maxlength="200" [(ngModel)]="c.judge" />
            </div>
            <div class="ds-field">
              <label [for]="'vc-c-' + childId()">Court</label>
              <input [id]="'vc-c-' + childId()" name="court" maxlength="200" [(ngModel)]="c.court" />
            </div>
            <div class="ds-field">
              <label [for]="'vc-l-' + childId()">Explained in</label>
              <select [id]="'vc-l-' + childId()" name="language" [(ngModel)]="c.explainedIn">
                @for (o of codes.options('consent-language'); track o.key) {
                  <option [value]="o.key">{{ o.label }}</option>
                }
              </select>
            </div>
            @if (c.explainedIn === 'interpreted') {
              <div class="ds-field">
                <label [for]="'vc-i-' + childId()">Interpreted into</label>
                <input
                  [id]="'vc-i-' + childId()"
                  name="interpreter"
                  maxlength="80"
                  [(ngModel)]="c.interpreterLanguage"
                />
              </div>
            }
            <button
              type="submit"
              class="ds-btn"
              [disabled]="
                busy() || !c.personId || !c.consentType || !c.consentOn || !c.judge.trim() || !c.court.trim()
              "
            >
              Record the consent
            </button>
          </fieldset>
        </form>
      }
    </section>
  `,
  styleUrl: './icwa.css',
})
export class IcwaCourtRecordsComponent extends IcwaWork {
  /** The case members who may consent (not the children). */
  readonly adults = input<{ id: string; name: string }[]>([]);
  protected readonly witnesses = signal<Witness[]>([]);
  protected readonly consents = signal<Consent[]>([]);
  protected w = this.blankWitness();
  protected c = this.blankConsent();
  protected testimonies: Record<string, { on: string; summary: string }> = {};
  protected withdrawals: Record<string, { on: string }> = {};

  protected async load(): Promise<void> {
    const v = await this.api.icwaGet<MifpaView>(`children/${this.childId()}/mifpa`);
    this.witnesses.set(v.witnesses.filter((x) => x.caseId === this.caseId()));
    this.consents.set(v.consents.filter((x) => x.caseId === this.caseId()));
  }

  protected testimonyFor = (w: Witness) => (this.testimonies[w.id] ??= { on: '', summary: '' });
  protected withdrawalFor = (c: Consent) => (this.withdrawals[c.id] ??= { on: '' });

  protected addWitness = () =>
    this.run(async () => {
      const w = this.w;
      await this.api.icwaPost(`children/${this.childId()}/expert-witnesses`, {
        caseId: this.caseId(),
        fullName: w.fullName,
        qualification: w.qualification,
        proceeding: w.proceeding,
        notAssignedCaseworker: w.notAssignedCaseworker,
        ...(w.diligentEfforts.trim() ? { diligentEfforts: w.diligentEfforts } : {}),
      });
      this.w = this.blankWitness();
      return 'Expert witness added.';
    });

  protected testimony = (w: Witness) =>
    this.run(async () => {
      const f = this.testimonyFor(w);
      await this.api.icwaPut(
        `expert-witnesses/${w.id}/testimony`,
        { testimonyOn: f.on, summary: f.summary },
        w.version,
      );
      delete this.testimonies[w.id];
      return 'Testimony recorded.';
    });

  protected addConsent = () =>
    this.run(async () => {
      const c = this.c;
      await this.api.icwaPost(`children/${this.childId()}/consents`, {
        caseId: this.caseId(),
        consentingPersonId: c.personId,
        consentBy: c.consentBy,
        consentType: c.consentType,
        consentOn: c.consentOn,
        judge: c.judge,
        court: c.court,
        explainedIn: c.explainedIn,
        ...(c.explainedIn === 'interpreted' ? { interpreterLanguage: c.interpreterLanguage } : {}),
      });
      this.c = this.blankConsent();
      return 'Consent recorded.';
    });

  protected withdraw = (c: Consent) =>
    this.run(async () => {
      await this.api.icwaPut(
        `consents/${c.id}/withdrawal`,
        { withdrawnOn: this.withdrawalFor(c).on },
        c.version,
      );
      delete this.withdrawals[c.id];
      return 'Withdrawal recorded.';
    });

  private blankWitness() {
    return {
      fullName: '',
      qualification: '',
      diligentEfforts: '',
      proceeding: '',
      notAssignedCaseworker: false,
    };
  }

  private blankConsent() {
    return {
      personId: '',
      consentBy: 'parent',
      consentType: '',
      consentOn: '',
      judge: '',
      court: '',
      explainedIn: 'english',
      interpreterLanguage: '',
    };
  }
}
