import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { dispositionFilename } from './content-disposition';

/** Increment 223 (A-5): which case page the assessment belongs to. */
export type AssessmentPdfKind = 'cps' | 'service';

/**
 * Increment 223 (A-5): the server-generated PDF of an assessment, fetched through the API client
 * (the auth interceptor adds the session's bearer token) and saved under the name the server gives.
 * A failed call is rethrown as an `HttpErrorResponse` whose body is the API's JSON problem (a blob
 * request receives its error body as a blob), so `toProblem` reads it as for any other call.
 */
@Injectable({ providedIn: 'root' })
export class AssessmentPdfApi {
  private readonly http = inject(HttpClient);

  private url(kind: AssessmentPdfKind, caseId: string, assessmentId: string): string {
    const base = environment.apiBase;
    return kind === 'cps'
      ? `${base}/investigation/cases/${caseId}/assessments/${assessmentId}/pdf`
      : `${base}/casework/assessments/${assessmentId}/pdf`;
  }

  /** Downloads the PDF and returns the file name it was saved under. */
  async download(
    kind: AssessmentPdfKind,
    caseId: string,
    assessmentId: string,
    fallback: string,
  ): Promise<string> {
    return this.downloadFrom(this.url(kind, caseId, assessmentId), fallback);
  }

  /**
   * Increment 236 (B12 service plan documents): any server-generated PDF under the API base, e.g.
   * `casework/plans/<id>/documents/in-home`; returns the file name it was saved under.
   */
  downloadPath(path: string, fallback: string): Promise<string> {
    return this.downloadFrom(`${environment.apiBase}/${path}`, fallback);
  }

  private async downloadFrom(url: string, fallback: string): Promise<string> {
    let res;
    try {
      res = await firstValueFrom(this.http.get(url, { observe: 'response', responseType: 'blob' }));
    } catch (err) {
      throw await withJsonBody(err);
    }
    const name = dispositionFilename(res.headers.get('Content-Disposition')) ?? `${fallback}.pdf`;
    saveBlob(res.body ?? new Blob([], { type: 'application/pdf' }), name);
    return name;
  }
}

async function withJsonBody(err: unknown): Promise<unknown> {
  if (!(err instanceof HttpErrorResponse) || !(err.error instanceof Blob)) return err;
  let body: unknown = null;
  try {
    body = JSON.parse(await err.error.text());
  } catch {
    body = null;
  }
  return new HttpErrorResponse({
    error: body,
    headers: err.headers,
    status: err.status,
    statusText: err.statusText,
    url: err.url ?? undefined,
  });
}

function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
