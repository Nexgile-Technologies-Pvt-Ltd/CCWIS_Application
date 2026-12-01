import { type DecisionTable, evaluate } from '@ccwis/engine-rules';
import { UI_USEFUL_LINKS } from '@ccwis/model';
import { describe, expect, it } from 'vitest';
import { usefulLinks } from './useful-links.js';

describe('ui.useful-links (increment 224, intake redesign)', () => {
  it('ships empty, so the Useful links card is hidden until an agency adds links', () => {
    expect(UI_USEFUL_LINKS.rules).toEqual([]);
    expect(UI_USEFUL_LINKS.outputs).toEqual(['label', 'url', 'icon']);
    expect(usefulLinks(evaluate(UI_USEFUL_LINKS, { card: 'useful-links' }).outputs)).toEqual([]);
  });

  it('keeps https links and application paths in order, and only sprite-like icon ids', () => {
    const table: DecisionTable = {
      ...UI_USEFUL_LINKS,
      rules: [
        {
          id: 'a',
          when: [{ any: true }],
          then: {
            label: 'Screening guidelines',
            url: 'https://example.org/screening',
            icon: 'local_library',
          },
        },
        { id: 'b', when: [{ any: true }], then: { label: 'Search', url: '/app/search', icon: 'Bad Icon!' } },
        {
          id: 'c',
          when: [{ any: true }],
          then: { label: 'Script', url: 'javascript:alert(1)', icon: 'link' },
        },
        { id: 'd', when: [{ any: true }], then: { label: 'Plain', url: 'http://example.org', icon: 'link' } },
        {
          id: 'e',
          when: [{ any: true }],
          then: { label: '', url: 'https://example.org/none', icon: 'link' },
        },
      ],
    };
    expect(usefulLinks(evaluate(table, { card: 'useful-links' }).outputs)).toEqual([
      { label: 'Screening guidelines', url: 'https://example.org/screening', icon: 'local_library' },
      { label: 'Search', url: '/app/search', icon: 'link' },
    ]);
  });
});
