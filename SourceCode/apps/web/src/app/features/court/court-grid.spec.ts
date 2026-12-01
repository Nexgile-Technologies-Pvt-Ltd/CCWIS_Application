import { isIconName } from '@ccwis/design/menu';
import { describe, expect, it } from 'vitest';
import {
  COURT_SECTIONS,
  courtPetitionId,
  HEARING_STATUS,
  hearingAlerts,
  hearingTone,
  petitionClients,
} from './court-grid';

/** Increment 241 (spec part B §B2): the Court sub-sections and grid values. Synthetic data only. */
describe('court grids (increment 241)', () => {
  it('names the five sub-sections in the reference order, each with an icon', () => {
    expect(COURT_SECTIONS.map((s) => s.label)).toEqual([
      'Petition Details',
      'Hearing Details',
      'Court Order',
      'Legal Custody',
      'TPR',
    ]);
    for (const s of COURT_SECTIONS) expect(isIconName(s.icon)).toBe(true);
  });

  it('shows "To be confirmed" until the Court Petition ID is entered', () => {
    expect(courtPetitionId({ docketNumber: null })).toBe('To be confirmed');
    expect(courtPetitionId({ docketNumber: '  ' })).toBe('To be confirmed');
    expect(courtPetitionId({ docketNumber: 'SYN-PET-1' })).toBe('SYN-PET-1');
  });

  it('lists the hearing clients: the child, then the other clients', () => {
    expect(
      petitionClients({
        childPersonId: 'SYN-c',
        childName: 'SYN Child',
        otherClients: [{ id: 'SYN-p', name: 'SYN Parent' }],
      }).map((c) => c.name),
    ).toEqual(['SYN Child', 'SYN Parent']);
  });

  it('names the hearing statuses Scheduled, Concluded, Continued and Cancelled (Q-A9)', () => {
    expect(Object.values(HEARING_STATUS)).toEqual(['Scheduled', 'Concluded', 'Continued', 'Cancelled']);
  });
});

/** Increment 258 (look kit): hearing pills and the hearing banners as priority alerts. */
describe('court look (increment 258)', () => {
  it('gives every hearing status a pill tone, words beside the colour', () => {
    expect(['scheduled', 'held', 'continued', 'cancelled', 'other'].map(hearingTone)).toEqual([
      'info',
      'success',
      'warning',
      'neutral',
      'neutral',
    ]);
  });

  it("turns the agency's banners into priority alerts with the banner words as the detail", () => {
    const alerts = hearingAlerts([
      { message: 'SYN banner one', tone: 'warning', hearingIds: ['h1'] },
      { message: 'SYN banner two', tone: 'error', hearingIds: ['h2', 'h3'] },
    ]);
    expect(alerts.map((a) => [a.title, a.detail])).toEqual([
      ['Upcoming hearing', 'SYN banner one'],
      ['Upcoming hearings (2)', 'SYN banner two'],
    ]);
    expect(alerts.every((a) => !a.link)).toBe(true);
    expect(hearingAlerts([])).toEqual([]);
  });
});
