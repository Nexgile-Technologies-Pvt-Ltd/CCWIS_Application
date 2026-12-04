import { ForbiddenError } from '@ccwis/contracts';
import type { FieldCaseKind } from '../../../common/field-work.js';
import { PERMISSIONS } from '../../authz/authz.api.js';
import type { Envelope } from './command-envelope.js';

/** The case permission of each case type's work endpoints. */
const CASE_USE: Record<FieldCaseKind, string> = {
  cps: 'investigation.case.use',
  service: 'casework.case.use',
};

/**
 * The permission a command needs: the one its web endpoint requires (@RequirePermission, at "use"),
 * so a command from the device never does more than its user may do online. The case services
 * check who may work the case; this is the role's grant, which the endpoint's guard checks online.
 */
export function requiredPermission(env: Pick<Envelope, 'type' | 'caseRef'>): string | null {
  switch (env.type) {
    case 'contact.record':
    case 'contact.update':
    case 'contact.revise':
    case 'assessment.save':
    case 'assessment.submit':
    case 'body-diagram.save':
      return env.caseRef ? CASE_USE[env.caseRef.kind] : null;
    case 'esign.sign':
      return 'esign.envelope.use';
    // C20: file.annotate, marks beside a photo, is a change to a document, as an upload is.
    case 'file.attach':
    case 'file.complete':
    case 'file.annotate':
      return PERMISSIONS.documentsDocumentUpload;
    default:
      return null;
  }
}

/** Refuses a command whose user lacks its permission, with the guard's message. */
export function assertPermitted(env: Pick<Envelope, 'type' | 'caseRef'>, caps: readonly string[]): void {
  const needed = requiredPermission(env);
  if (needed && !caps.includes(needed)) throw new ForbiddenError('You do not have permission to do this.');
}
