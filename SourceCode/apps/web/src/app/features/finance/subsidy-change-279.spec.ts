import { describe, expect, it } from 'vitest';
import {
  blankExtension,
  blankSwitch,
  canSubmitExtension,
  canSubmitSwitch,
  changeKind,
  changeStatus,
} from './subsidy-change-ui';

describe('increment 279 agreement changes (screen words)', () => {
  it('names the change by program and shows the status in words', () => {
    expect(changeKind({ kind: 'switch-payee' }, 'guardianship')).toBe('Switch guardian');
    expect(changeKind({ kind: 'switch-payee' }, 'adoption')).toBe('Switch adoptive parent');
    expect(changeKind({ kind: 'extension' }, 'adoption')).toBe('Extension past 18');
    expect(changeStatus('review')).toEqual({ text: 'Review', tone: 'info' });
    expect(changeStatus('denied').text).toBe('Denied');
  });

  it('enables a switch with the effective date and the reason', () => {
    expect(canSubmitSwitch(blankSwitch())).toBe(false);
    expect(canSubmitSwitch({ ...blankSwitch(), effectiveOn: '2026-11-12' })).toBe(false);
    expect(canSubmitSwitch({ effectiveOn: '2026-11-12', reason: 'death', notes: '' })).toBe(true);
  });

  it('enables an extension after the current end, at the latest the day before the 21st birthday', () => {
    const f = (extendTo: string) => ({ ...blankExtension(), extendTo });
    expect(canSubmitExtension(f(''), '2028-06-01', '2031-05-31')).toBe(false);
    expect(canSubmitExtension(f('2028-06-01'), '2028-06-01', '2031-05-31')).toBe(false);
    expect(canSubmitExtension(f('2031-06-01'), '2028-06-01', '2031-05-31')).toBe(false);
    expect(canSubmitExtension(f('2031-05-31'), '2028-06-01', '2031-05-31')).toBe(true);
  });
});
