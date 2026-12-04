import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';

/** A marker as CCWIS Field recorded it (positions are fractions of its outline, 0 to 1). */
export interface BodyMarkerView {
  readonly id: string;
  readonly outline: { readonly id: string; readonly version: number };
  readonly view: string;
  readonly x: number;
  readonly y: number;
  /** `injury-area` code key. */
  readonly region: string;
  /** `injury-characteristic` code keys. */
  readonly types: readonly string[];
  readonly lengthCm: number | null;
  readonly widthCm: number | null;
  readonly colour: string | null;
  readonly pattern: string | null;
  readonly count: number | null;
  readonly description: string | null;
  readonly childStatement: string | null;
  readonly caregiverExplanation: string | null;
  readonly observedAt: string;
  readonly observedByName: string | null;
  readonly photoIds: readonly string[];
}

export interface BodyDiagramView {
  readonly id: string;
  readonly contactId: string;
  readonly childPersonId: string;
  readonly noVisibleInjuries: boolean;
  readonly capturedAt: string;
  /** The diagram this one corrects, and the one that corrected it. */
  readonly previousId: string | null;
  readonly replacedBy: string | null;
  readonly markers: readonly BodyMarkerView[];
}

/** GET /mobile/body-diagrams (MOB-BODY-12): null when the user may not see injury diagrams. */
@Injectable({ providedIn: 'root' })
export class BodyDiagramsApi {
  private readonly http = inject(HttpClient);

  async list(
    caseKind: 'cps' | 'service',
    caseId: string,
    contactId?: string | null,
  ): Promise<BodyDiagramView[] | null> {
    const q = new URLSearchParams({ caseKind, caseId, ...(contactId ? { contactId } : {}) });
    try {
      const r = await firstValueFrom(
        this.http.get<{ diagrams: BodyDiagramView[] }>(`${environment.apiBase}/mobile/body-diagrams?${q}`),
      );
      return r.diagrams;
    } catch (err) {
      // The restricted injury-media category (decision D12): without it there is nothing to show.
      if ((err as { status?: number }).status === 403) return null;
      throw err;
    }
  }
}
