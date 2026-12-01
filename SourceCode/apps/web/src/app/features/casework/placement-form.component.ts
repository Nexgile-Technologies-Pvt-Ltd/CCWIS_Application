import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AlertComponent, IconComponent, shortDate } from '@ccwis/design/angular';
import {
  CcwisApi,
  type PlacementDetails,
  type Provider,
  type RateCategory,
  type RemovalView,
} from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels, personName } from '../../shared/labels';
import { dateTimeIso, namesText, rateCategoryText } from './removal-workspace';
import {
  type Missing,
  placementMissing,
  placementProblemLines,
  structureFromProvider,
} from './placement-entry';

/**
 * Increment 228 (OOH-D-23; B6 PLACEMENT DETAILS): the chosen provider, read-only. From increment
 * 250's `GET removals/:id/provider-search/:providerId`; null fields are "Not recorded".
 */
export interface ProviderDetails {
  readonly externalId: string;
  readonly name: string;
  readonly organizationName: string | null;
  readonly address: string | null;
  readonly primaryWorker: string | null;
  readonly phone: string | null;
  /** Increment 243: B6 Description; the provider read model has no source yet (250 open item 4). */
  readonly description?: string | null;
  /** Increment 243 (OOH-29): the structures the provider offers; the first pre-fills the form. */
  readonly placementStructures?: readonly string[];
}

export const PLACEMENT_FORM_CODES = [
  'placement-setting',
  'placement-location',
  'placement-structure',
  'placement-relationship',
  'placement-decline-reason',
  'placement-reminder',
  'provider-type',
  'licence-status',
] as const;

/** A `datetime-local` value for now, in the browser's time zone. */
export function localInput(iso?: string): string {
  const d = iso ? new Date(iso) : new Date(Date.now());
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
export const toIso = (local: string) => (local ? new Date(local).toISOString() : '');

interface Form {
  providerId: string;
  responseAccepted: '' | 'yes' | 'no';
  declineReason: string;
  responseComments: string;
  structure: string;
  relationshipToChild: string;
  /** Increment 228 (B6): Begin Date and Begin Time are two fields. */
  startOn: string;
  startTime: string;
  /** Increment 243 (B6): the outside-jurisdiction check box opens the AFCARS location fields. */
  outsideJurisdiction: boolean;
  location: string;
  jurisdiction: string;
  justification: string;
  luggageHad: '' | 'yes' | 'no';
  luggageNew: '' | 'yes' | 'no';
  exception: boolean;
  exceptionReason: string;
}

/**
 * Increment 176: the Add Provider placement. Increment 228 (OOH-D-21, 23, 25; B6): PLACEMENT DETAILS
 * read-only, the rate category, Begin Date and Begin Time, BACK TO SEARCH RESULTS; several children
 * (`alsoFor`) get one placement each with the same provider (Q-5).
 *
 * Increment 243 (spec part A OOH-29; spec part B, B6 "Add provider form" and "Messages"): exactly the
 * B6 parts, PLACEMENT DETAILS (with the outside-jurisdiction check box and the automatic Referral
 * Sent Date), RESPONSE (a No needs Reason for Decline and Comments and is saved as declined;
 * Placement Structure pre-filled from the provider; Rate Category automatic), PLACEMENT ENTRY,
 * the least-restrictive explanation and LUGGAGE (the new-luggage question only after No). Send for
 * approval checks the form first and shows the B6 messages; a server failure shows "Something went
 * wrong! Please retry" and the server's own B6 refusals as they come.
 */
@Component({
  selector: 'ccwis-placement-form',
  imports: [FormsModule, RouterLink, AlertComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './placement-form.component.html',
  styleUrl: './removals-section.component.css',
})
export class PlacementFormComponent {
  private readonly api = inject(CcwisApi);
  private readonly cd = inject(ChangeDetectorRef);
  protected readonly codes = inject(CodeLabels);
  readonly removal = input.required<RemovalView>();
  readonly providers = input<Provider[]>([]);
  /** Increment 228 (Q-5): the other ticked children's removals; each gets the same placement. */
  readonly alsoFor = input<readonly RemovalView[]>([]);
  /** Increment 228 (OOH-D-25): structure → rate category, from the case view (226). */
  readonly rateCategories = input<Readonly<Record<string, RateCategory>>>({});
  readonly changed = output<string>();
  /** Increment 228: sent for approval; the message (the section shows the next steps with it). */
  readonly placed = output<string>();
  /** Increment 228 (B6): BACK TO SEARCH RESULTS. */
  readonly back = output<void>();

  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly missing = signal<readonly Missing[]>([]);
  protected readonly busy = signal(false);
  protected readonly details = signal<ProviderDetails | null>(null);
  protected readonly rateText = rateCategoryText;
  protected readonly lines = placementProblemLines;
  private readonly route = inject(ActivatedRoute);

  /**
   * Increment 278 (GAP4-4): a placement refused because it overlaps a subsidy agreement in effect
   * links to the child's suspensions (the guardianship Suspension step), where the worker suspends
   * the payments from the placement date.
   */
  protected overlapLink(p: ApiProblem): string[] | null {
    const caseId = this.route.snapshot.paramMap.get('id');
    if (!caseId || !p.details.some((d) => d.code === 'OVERLAPS_SUBSIDY')) return null;
    return ['/app/casework/cases', caseId, 'subsidy-suspensions'];
  }
  /** B6 Referral Sent Date: automatic, the day the server records the referral. */
  protected readonly referralOn = shortDate(localInput().slice(0, 10));
  protected form: Form = this.blank();
  private detailsFor = '';

  protected legend(): string {
    const names = [this.removal(), ...this.alsoFor()].map((r) => personName(r.child));
    return `Create a placement for ${namesText(names)}`;
  }

  /** A provider chosen from the search (Next) or the match fills the form. */
  choose(choice: { providerId: string; exception: boolean }): void {
    this.form = { ...this.blank(), providerId: choice.providerId, exception: choice.exception };
    this.missing.set([]);
    this.problem.set(null);
    void this.loadDetails();
    this.cd.markForCheck();
  }

  /** Increment 228 (OOH-D-23): the read-only PLACEMENT DETAILS; 243 pre-fills the structure from it. */
  protected async loadDetails(): Promise<void> {
    const id = this.form.providerId;
    this.detailsFor = id;
    if (!id) return this.details.set(null);
    const listed = this.providers().find((p) => p.id === id);
    const fallback: ProviderDetails | null = listed
      ? {
          externalId: listed.externalId,
          name: listed.name,
          organizationName: null,
          address: listed.address ?? null,
          primaryWorker: null,
          phone: null,
        }
      : null;
    let d: ProviderDetails | null;
    try {
      d = await this.api.caseworkGet<ProviderDetails>(
        `removals/${this.removal().id}/provider-search/${encodeURIComponent(id)}`,
      );
    } catch {
      d = fallback;
    }
    if (this.detailsFor !== id) return;
    this.details.set(d);
    const known = this.codes.options('placement-structure').map((o) => o.key);
    if (!this.form.structure) this.form.structure = structureFromProvider(d?.placementStructures, known);
    this.cd.markForCheck();
  }

  /** BACK TO SEARCH RESULTS: the provider is cleared and the search results show again. */
  protected backToSearch(): void {
    this.form = this.blank();
    this.detailsFor = '';
    this.details.set(null);
    this.missing.set([]);
    this.problem.set(null);
    this.back.emit();
  }

  protected id(field: string): string {
    return `pf-${field}-${this.removal().id}`;
  }
  protected invalid(field: string): boolean {
    return this.missing().some((m) => m.field === field);
  }

  /** Outside the jurisdiction: every location but in-state. */
  protected outsideLocations() {
    return this.codes.options('placement-location').filter((o) => o.key !== 'in-state');
  }

  protected save = async (): Promise<void> => {
    const f = this.form;
    const missing = placementMissing(f);
    this.missing.set(missing);
    this.problem.set(null);
    if (missing.length) {
      const first = missing[0]!.field;
      setTimeout(() => document.getElementById(this.id(first === 'provider' ? 'back' : first))?.focus());
      return;
    }
    this.busy.set(true);
    try {
      const out = await this.send(f);
      if (typeof out === 'string') this.changed.emit(out);
      else this.placed.emit(out.placed);
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  };

  private body(f: Form) {
    const declined = f.responseAccepted === 'no';
    const details: PlacementDetails = {
      responseAccepted: f.responseAccepted || undefined,
      structure: f.structure,
      outsideJurisdiction: f.outsideJurisdiction,
      ...(f.responseComments.trim() ? { responseComments: f.responseComments } : {}),
      ...(declined ? { declineReason: f.declineReason } : {}),
      ...(!declined && f.relationshipToChild ? { relationshipToChild: f.relationshipToChild } : {}),
      ...(!declined && f.luggageHad
        ? {
            luggage: {
              had: f.luggageHad,
              ...(f.luggageHad === 'no' && f.luggageNew ? { newPurchased: f.luggageNew } : {}),
            },
          }
        : {}),
    };
    return {
      providerId: f.providerId,
      startAt: dateTimeIso(f.startOn, f.startTime),
      details,
      ...(!declined && f.justification.trim() ? { justification: f.justification } : {}),
      ...(!declined && f.exception && f.exceptionReason.trim() ? { exceptionReason: f.exceptionReason } : {}),
      location: f.outsideJurisdiction ? f.location : 'in-state',
      ...(f.outsideJurisdiction ? { jurisdiction: f.jurisdiction } : {}),
    };
  }

  private async send(f: Form): Promise<string | { placed: string }> {
    const body = this.body(f);
    // Increment 228 (Q-5): one placement per child, the same provider; stop at the first refusal.
    const done: string[] = [];
    for (const r of [this.removal(), ...this.alsoFor()]) {
      try {
        await this.api.casework(`removals/${r.id}/placements`, body);
        done.push(personName(r.child));
      } catch (err) {
        if (!done.length) throw err;
        const p = toProblem(err);
        this.problem.set({
          ...p,
          status: 422,
          details: [],
          message: `Sent for ${namesText(done)}. Not sent for ${personName(r.child)}: ${this.lines(p).join(' ')}`,
        });
        break;
      }
    }
    const declined = f.responseAccepted === 'no';
    this.form = this.blank();
    this.details.set(null);
    if (declined) return `The provider’s decline is saved for ${namesText(done)}. No placement was made.`;
    return { placed: `Sent to the supervisor for approval for ${namesText(done)}.` };
  }

  private blank(): Form {
    return {
      providerId: '',
      responseAccepted: '',
      declineReason: '',
      responseComments: '',
      structure: '',
      relationshipToChild: '',
      startOn: localInput().slice(0, 10),
      startTime: localInput().slice(11, 16),
      outsideJurisdiction: false,
      location: '',
      jurisdiction: '',
      justification: '',
      luggageHad: '',
      luggageNew: '',
      exception: false,
      exceptionReason: '',
    };
  }
}
