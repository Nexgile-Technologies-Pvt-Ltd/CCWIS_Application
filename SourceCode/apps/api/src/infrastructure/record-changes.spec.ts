import { describe, expect, it } from 'vitest';
import { RECORD_CHANGED, RecordChangeFeed } from './record-changes.js';

const ID = '01a19702-47ca-7d83-a064-9aa185ff9e9f';

describe('record change feed (increment 164)', () => {
  const feed = new RecordChangeFeed();
  feed.watch(['person', 'intake.report']);

  it('is named as an event', () => {
    expect(RECORD_CHANGED).toBe('audit.Record.Changed.v1');
  });

  it('turns an audited change of a watched record into a change', () => {
    expect(feed.isChange({ action: 'person.created', entityType: 'person', entityId: ID })).toBe(true);
    expect(
      feed.isChange({ action: 'intake.report-restricted', entityType: 'intake.report', entityId: ID }),
    ).toBe(true);
  });

  it('ignores reads, unwatched records and ids that are not uuids', () => {
    for (const action of [
      'person.sensitive-viewed',
      'person.identifier-revealed',
      'document.downloaded',
      'notify.notified',
    ])
      expect(feed.isChange({ action, entityType: 'person', entityId: ID })).toBe(false);
    expect(feed.isChange({ action: 'finance.case-read', entityType: 'person', entityId: ID })).toBe(false);
    expect(feed.isChange({ action: 'icpc.sent', entityType: 'icpc.request', entityId: ID })).toBe(false);
    expect(feed.isChange({ action: 'person.created', entityType: 'person', entityId: 'P-1' })).toBe(false);
  });
});
