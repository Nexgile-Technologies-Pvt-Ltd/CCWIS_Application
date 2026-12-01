import { describe, expect, it } from 'vitest';
import { dispositionFilename } from './content-disposition';

describe('dispositionFilename (increment 223)', () => {
  it('reads the quoted name the API sends', () => {
    expect(dispositionFilename('attachment; filename="SYN-CPS-26-00001 Safety Assessment.pdf"')).toBe(
      'SYN-CPS-26-00001 Safety Assessment.pdf',
    );
  });
  it('prefers the RFC 6266 encoded name', () => {
    expect(dispositionFilename(`attachment; filename="a.pdf"; filename*=UTF-8''Home%20Health.pdf`)).toBe(
      'Home Health.pdf',
    );
  });
  it('reads an unquoted name and has none without a header', () => {
    expect(dispositionFilename('attachment; filename=report.pdf')).toBe('report.pdf');
    expect(dispositionFilename(null)).toBeNull();
    expect(dispositionFilename('attachment')).toBeNull();
  });
});
