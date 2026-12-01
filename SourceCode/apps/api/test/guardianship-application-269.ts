import { GAP_ACKNOWLEDGEMENTS } from '@ccwis/model';
import type request from 'supertest';

type Api = () => ReturnType<typeof request>;

/** A 1×1 PNG, the smallest drawing the signature pad can send (synthetic). */
export const DRAWN =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

/** Increment 269 (GAP1-20…1-22): complete answers of the application form v3. */
export function applicationAnswers(dateAgo: (days: number) => string): Record<string, unknown> {
  return {
    primaryRelationship: 'maternal-uncle',
    planningMeetingOn: dateAgo(40),
    approvedResourceParent: true,
    primarySignedOn: dateAgo(35),
    directorSignedOn: dateAgo(34),
    ...Object.fromEntries(GAP_ACKNOWLEDGEMENTS.map(([k]) => [k, true])),
  };
}

/** Signs the application as `signer` (typed, or drawn with the typed name). */
export function signApplication(
  api: Api,
  headers: Record<string, string>,
  guardianshipId: string,
  signer: 'primary' | 'secondary' | 'director',
  typedName: string,
  drawn = true,
) {
  return api()
    .put(`/api/v1/casework/guardianships/${guardianshipId}/application/signatures/${signer}`)
    .set(headers)
    .send(drawn ? { method: 'drawn', typedName, drawnImage: DRAWN } : { method: 'typed', typedName });
}
