import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AddressSearchComponent } from '../../shared/address-search.component';
import { AlertComponent, IconComponent } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels } from '../../shared/labels';
import { agencyToday } from '../../core/session/session.service';
import type { CourtView, HearingView, PetitionView } from './court-types';

export const COURT_ORDER_CODES = [
  'hearing-outcome',
  'court-order-language',
  'court-order-checklist',
  'hcdm-role',
  'permanency-goal',
  'qrtp-decision',
] as const;

/**
 * Increment 177: the CJAMS Court Order (MAP r671-712; S-ADP r59-61): the multi-select hearing
 * outcome, the court ordered language with details (the IV-E findings follow from it on the
 * server, `court.order-language`), the removal episode, the checklist, the health care decision
 * maker for psychotropic medication and the order details, confirmed before saving.
 */
@Component({
  selector: 'ccwis-court-order-form',
  imports: [AddressSearchComponent, IconComponent, FormsModule, AlertComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './court-order-form.component.html',
  styleUrl: './court-section.component.css',
})
export class CourtOrderFormComponent {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly hearing = input.required<HearingView>();
  readonly petition = input.required<PetitionView>();
  readonly court = input.required<CourtView>();
  readonly saved = output<string>();
  readonly cancelled = output<void>();
  /** Increment 267 (ADP1-24): the id of the order saved, for the TPR detail that may follow. */
  readonly recorded = output<string>();

  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly confirming = signal(false);
  protected readonly removals = computed(() =>
    (this.court().removals ?? []).filter((r) => r.childPersonId === this.petition().childPersonId),
  );

  protected f = {
    orderedOn: agencyToday(),
    outcomes: {} as Record<string, boolean>,
    language: {} as Record<string, boolean>,
    languageDetails: {} as Record<string, string>,
    goal: '',
    delay: false,
    delayDays: 0,
    removalId: '',
    checklist: {} as Record<string, boolean>,
    visitationDetails: '',
    acknowledged: false,
    qrtp: '',
    hcdmRole: '',
    hcdmAuthorized: false,
    hcdmName: '',
    hcdmEmail: '',
    hcdmPhone: '',
    hcdmAddress: '',
    details: '',
  };

  protected chosen(map: Record<string, boolean>): string[] {
    return Object.keys(map).filter((k) => map[k]);
  }

  protected complete(): boolean {
    const f = this.f;
    return (
      !!f.orderedOn &&
      this.chosen(f.outcomes).length > 0 &&
      f.details.trim().length > 0 &&
      (!f.language['no-efforts-prevent'] || f.acknowledged)
    );
  }

  protected save = async () => {
    const f = this.f;
    this.problem.set(null);
    this.busy.set(true);
    try {
      const language = Object.fromEntries(
        this.chosen(f.language).map((k) => [
          k,
          f.languageDetails[k]?.trim() ? { details: f.languageDetails[k] } : {},
        ]),
      );
      const checklist = Object.fromEntries(
        this.chosen(f.checklist).map((k) => [
          k,
          k === 'visitation' && f.visitationDetails.trim() ? { details: f.visitationDetails } : {},
        ]),
      );
      const created = (await this.api.courtPost(`hearings/${this.hearing().id}/order`, {
        orderedOn: f.orderedOn,
        outcomes: this.chosen(f.outcomes),
        note: f.details,
        noEffortsAcknowledged: f.acknowledged,
        ...(f.goal ? { permanencyGoal: f.goal } : {}),
        ...(f.qrtp ? { qrtpDecision: f.qrtp } : {}),
        ...(f.removalId ? { removalId: f.removalId } : {}),
        details: {
          language,
          checklist,
          ...(f.delay ? { delayRemovalDays: Number(f.delayDays) || 0 } : {}),
          ...(f.hcdmRole || f.hcdmName.trim()
            ? {
                hcdm: {
                  ...(f.hcdmRole ? { role: f.hcdmRole } : {}),
                  authorized: f.hcdmAuthorized,
                  ...(f.hcdmName.trim() ? { name: f.hcdmName } : {}),
                  ...(f.hcdmEmail.trim() ? { email: f.hcdmEmail } : {}),
                  ...(f.hcdmPhone.trim() ? { phone: f.hcdmPhone } : {}),
                  ...(f.hcdmAddress.trim() ? { address: f.hcdmAddress } : {}),
                },
              }
            : {}),
        },
      })) as { id?: string } | null;
      this.confirming.set(false);
      this.saved.emit('Court order recorded.');
      if (created?.id) this.recorded.emit(created.id);
    } catch (err) {
      this.confirming.set(false);
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  };
}
