/** The signature certificate of an executed envelope (increment 76), as the e-sign API returns it. */
export interface Certificate {
  envelopeId: string;
  title: string;
  caseNumber: string;
  child: { name: string; personNumber: string } | null;
  document: { title: string; sha256: string; unchanged: boolean };
  sentAt: string | null;
  executedAt: string;
  executedBy: string;
  issuedAt: string;
  issuedBy: string;
  signers: {
    position: number;
    role: string;
    name: string;
    status: string;
    method: string | null;
    typedName: string | null;
    drawnImage: string | null;
    identityCheck: string | null;
    attested: boolean | null;
    signedAt: string | null;
    signedSha256: string | null;
    hashMatches: boolean;
    capturedBy: string;
  }[];
}
