import type { StripItem, TimelineEntry, WidgetAlert, WidgetPerson } from '@ccwis/design/angular';
import type { Certificate } from './certificate.types';

/**
 * Increment 196: the signature certificate's right rail, from the certificate the page already
 * loads: the signers, how many signed hashes still match, the document check and the envelope's
 * events. The rail does not print.
 */
export const certificateGlance = {
  figures(c: Certificate): StripItem[] {
    const signed = c.signers.filter((s) => s.signedAt).length;
    const matching = c.signers.filter((s) => s.hashMatches).length;
    return [
      {
        key: 'signed',
        label: 'Signed',
        value: `${signed} of ${c.signers.length}`,
        tone: signed === c.signers.length ? 'success' : 'warning',
        icon: 'draw',
      },
      {
        key: 'hash',
        label: 'Hashes matching',
        value: `${matching} of ${c.signers.length}`,
        tone: matching === c.signers.length ? 'success' : 'error',
        icon: 'fingerprint',
      },
      {
        key: 'file',
        label: 'Stored file',
        value: c.document.unchanged ? 'Intact' : 'Altered',
        tone: c.document.unchanged ? 'success' : 'error',
        icon: c.document.unchanged ? 'verified' : 'gpp_bad',
      },
    ];
  },

  alerts(c: Certificate): WidgetAlert[] {
    const mismatched = c.signers.filter((s) => !s.hashMatches).length;
    return [
      ...(c.document.unchanged
        ? []
        : [{ key: 'file', tone: 'error' as const, title: 'File altered after signing', icon: 'gpp_bad' }]),
      ...(mismatched
        ? [
            {
              key: 'hash',
              tone: 'error' as const,
              title: `${mismatched} signed ${mismatched === 1 ? 'hash differs' : 'hashes differ'} from the file`,
            },
          ]
        : []),
    ];
  },

  people(c: Certificate): WidgetPerson[] {
    return c.signers.map((s) => ({
      id: `s-${s.position}`,
      name: s.name,
      roles: [s.role],
      status: s.signedAt ? 'Signed' : undefined,
    }));
  },

  activity(c: Certificate): TimelineEntry[] {
    const at = (when: string, title: string, icon: string, detail = ''): TimelineEntry => ({
      at: when,
      title,
      detail,
      category: 'Envelope',
      icon,
      tone: 'info',
    });
    return [
      ...(c.sentAt ? [at(c.sentAt, 'Sent for signature', 'send')] : []),
      ...c.signers.flatMap((s) => (s.signedAt ? [at(s.signedAt, 'Signature captured', 'draw', s.role)] : [])),
      at(c.executedAt, 'Envelope executed', 'task_alt'),
      at(c.issuedAt, 'Certificate issued', 'workspace_premium'),
    ];
  },
};
