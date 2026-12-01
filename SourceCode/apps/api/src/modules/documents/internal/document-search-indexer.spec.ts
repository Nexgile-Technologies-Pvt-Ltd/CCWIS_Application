import { describe, expect, it } from 'vitest';
import { indexFieldText } from './document-search-indexer.js';

describe('document search entries (increment 164)', () => {
  it('indexes the words of document index fields, never ids', () => {
    expect(
      indexFieldText({
        keywords: 'SYN attendance',
        receivedFrom: ['SYN School', ''],
        pages: 3,
        persons: ['01a19702-47ca-7d83-a064-9aa185ff9e9f'],
      }),
    ).toEqual(['SYN attendance', 'SYN School', '3']);
  });
});
