import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type { MedicationRefill } from '@ccwis/contracts';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';

/** One captured change of a medication record (the Audit log). */
export interface HealthAuditEntry {
  readonly at: string;
  readonly by: string;
  readonly action: string;
  readonly changes: readonly { field: string; from: string; to: string }[];
}

/**
 * Person profile › Health sub-sections (video 10 validation, increments 216–218): entries are
 * health records (`sections/health`) with `details.<kind>`; medications also have refill, change
 * and audit log; uploads go through the documents module (category `medical`). A client of its own
 * (CcwisApi is at its size limit). Writes send the record version (If-Match).
 */
@Injectable({ providedIn: 'root' })
export class PersonHealthApi {
  private readonly http = inject(HttpClient);
  private readonly base = environment.apiBase;

  private persons(id: string, path: string): string {
    return `${this.base}/persons/${id}/${path}`;
  }

  private ifMatch(version: number) {
    return { headers: { 'If-Match': String(version) } };
  }

  add(personId: string, body: unknown): Promise<{ id: string }> {
    return firstValueFrom(this.http.post<{ id: string }>(this.persons(personId, 'sections/health'), body));
  }

  update(personId: string, itemId: string, body: unknown, version: number): Promise<{ id: string }> {
    return firstValueFrom(
      this.http.put<{ id: string }>(
        this.persons(personId, `sections/health/${itemId}`),
        body,
        this.ifMatch(version),
      ),
    );
  }

  /** "Entered in error": a soft delete with the reason. */
  remove(personId: string, itemId: string, reason: string): Promise<unknown> {
    return firstValueFrom(
      this.http.post(this.persons(personId, `sections/health/${itemId}/remove`), { reason }),
    );
  }

  refill(personId: string, itemId: string, refill: MedicationRefill, version: number): Promise<unknown> {
    return firstValueFrom(
      this.http.post(
        this.persons(personId, `health/medications/${itemId}/refill`),
        refill,
        this.ifMatch(version),
      ),
    );
  }

  change(
    personId: string,
    itemId: string,
    body: { changedOn: string; stopReason: string; medication: unknown },
    version: number,
  ): Promise<{ id: string }> {
    return firstValueFrom(
      this.http.post<{ id: string }>(
        this.persons(personId, `health/medications/${itemId}/change`),
        body,
        this.ifMatch(version),
      ),
    );
  }

  auditLog(personId: string, itemId: string): Promise<HealthAuditEntry[]> {
    return firstValueFrom(
      this.http.get<HealthAuditEntry[]>(this.persons(personId, `health/medications/${itemId}/audit-log`)),
    );
  }

  /** Uploads a file as a `medical` document about the person and returns its id. */
  async upload(personId: string, file: File, title: string): Promise<string> {
    const ticket = await firstValueFrom(
      this.http.post<{ document: { id: string }; uploadUrl: string }>(
        `${this.base}/documents/upload-requests`,
        {
          categoryKey: 'medical',
          subjectType: 'person.person',
          subjectId: personId,
          title,
          contentType: file.type || 'application/octet-stream',
          sizeBytes: file.size,
        },
      ),
    );
    const put = await fetch(ticket.uploadUrl, {
      method: 'PUT',
      headers: { 'content-type': file.type || 'application/octet-stream' },
      body: file,
    });
    if (!put.ok) throw new Error('The file could not be stored. Try again.');
    await firstValueFrom(this.http.post(`${this.base}/documents/${ticket.document.id}/complete`, {}));
    return ticket.document.id;
  }
}
