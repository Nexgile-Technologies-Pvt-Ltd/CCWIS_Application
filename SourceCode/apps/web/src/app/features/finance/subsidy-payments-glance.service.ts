import { Injectable, signal } from '@angular/core';
import type { CaseSubsidyPayments } from '../../core/api/ccwis-api';

/**
 * Increment 273: the open Payments section's view, for the case page's right rail (the section sets
 * it when it loads and clears it when it closes), like the assessment form rail of increment 206.
 */
@Injectable({ providedIn: 'root' })
export class SubsidyPaymentsGlance {
  readonly view = signal<CaseSubsidyPayments | null>(null);
}
