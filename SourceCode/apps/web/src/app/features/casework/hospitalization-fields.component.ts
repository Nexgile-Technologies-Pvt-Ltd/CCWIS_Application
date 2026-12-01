import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AddressSearchComponent } from '../../shared/address-search.component';
import type { ArrangementDetails } from '../../core/api/ccwis-api';
import { CodeLabels } from '../../shared/labels';

export type Hospital = NonNullable<ArrangementDetails['hospitalization']>;
/** The API's limit on the reason details. */
export const REASON_DETAILS_MAX = 280;
export type HospitalAddress = NonNullable<Hospital['hospitalAddress']>;
export const blankHospital = (): Hospital => ({
  hospitalName: '',
  phone: '',
  reason: '',
  overstay: 'no',
  hospitalAddress: {},
});

/** The hospitalization answers as the API takes them: blanks left out, the ER start as an instant. */
export function hospitalBody(h: Hospital, toIso: (local: string) => string): Hospital {
  const address = Object.fromEntries(
    Object.entries(h.hospitalAddress ?? {}).filter(([, v]) => typeof v === 'string' && v.trim() !== ''),
  ) as HospitalAddress;
  const days = Number(h.daysMedicalNecessity);
  return Object.fromEntries(
    Object.entries({
      ...h,
      hospitalAddress: Object.keys(address).length
        ? { ...address, ...(address.state ? { state: address.state.toUpperCase() } : {}) }
        : undefined,
      daysMedicalNecessity:
        h.daysMedicalNecessity === undefined || String(h.daysMedicalNecessity) === '' ? undefined : days,
      admittedOn: h.inpatientAdmission === 'yes' ? h.admittedOn : undefined,
      dischargedOn: h.discharged === 'yes' ? h.dischargedOn : undefined,
      // Increment 229: the overstay start and reason belong to Overstay "Yes" only.
      overstayStartOn: h.overstay === 'yes' ? h.overstayStartOn : undefined,
      overstayReason: h.overstay === 'yes' ? h.overstayReason : undefined,
      erStartAt: h.erStartAt && h.erVisit !== 'no' ? toIso(h.erStartAt) : undefined,
    }).filter(([, v]) => v !== '' && v !== undefined),
  ) as Hospital;
}

/**
 * Increment 184 (OOH-51; FD 15 ¶260-269, img19, img20): the CJAMS Hospitalization block of a
 * hospital living arrangement. The Type of Hospitalization is worked out from the living
 * arrangement type by the agency's rule when the arrangement is sent; the total length of stay is
 * counted from its start to its end. Documents are uploaded on the arrangement once it is sent.
 */
@Component({
  selector: 'ccwis-hospitalization-fields',
  imports: [FormsModule, AddressSearchComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './hospitalization-fields.component.html',
  styleUrl: './removals-section.component.css',
})
export class HospitalizationFieldsComponent {
  protected readonly codes = inject(CodeLabels);
  /** The answers, changed in place (the host sends them). */
  readonly hospital = input.required<Hospital>();
  /** The living arrangement type chosen (its label is shown with the derived type). */
  readonly arrangementType = input('');

  /** Increment 229 (OOH-D-45): characters left of the 280 the reason details take. */
  protected remaining(text: string | undefined): number {
    return Math.max(0, REASON_DETAILS_MAX - (text?.length ?? 0));
  }

  protected address(): HospitalAddress {
    const h = this.hospital();
    return (h.hospitalAddress ??= {});
  }
}
