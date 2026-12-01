import { createHash } from 'node:crypto';
import { SEARCH_KINDS, type SearchDocument } from '../search.api.js';

/**
 * Increment 164: the index entry as stored and the ranked query, as pure functions.
 *
 * Ranking (product owner brief): an exact record number or identifier first, then name
 * similarity (the whole name exactly, all name words, then the words with typing errors), then
 * full text. A date in the query (`YYYY-MM-DD` or `MM/DD/YYYY`) matches dates of birth: alone it
 * finds the people born that day; with a name it raises those born that day.
 */

/** Identifiers are compared without case, spaces or punctuation: "SYN-123 45" = "syn12345". */
export const normId = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]/g, '');

/** The stored form of an identifier: a hash, so identifier values (SSN, Medicaid id) never sit in the index. */
export const idHash = (value: string): string => createHash('sha256').update(normId(value)).digest('hex');

export const SCORE = { identifier: 1000, exactName: 200, allNames: 50, fuzzyName: 20, birthDate: 20 };

/** The stored entry: the document without the identifiers' values, stamped with its build version. */
export function toStored(doc: SearchDocument, version: number) {
  const { identifiers, ...rest } = doc;
  return {
    ...rest,
    subjectType: SEARCH_KINDS[doc.kind].subjectType,
    names: [...new Set(doc.names.map((n) => n.trim()).filter(Boolean))],
    idHashes: [...new Set(identifiers.filter((v) => normId(v).length > 0).map(idHash))],
    indexedAt: version,
  };
}

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
const US = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;

/** A query word read as a calendar date (`YYYY-MM-DD` or `MM/DD/YYYY`), or null. */
export function asDate(word: string): string | null {
  const iso = ISO.exec(word);
  const us = US.exec(word);
  const [y, m, d] = iso
    ? [iso[1], iso[2], iso[3]]
    : us
      ? [us[3], us[1]!.padStart(2, '0'), us[2]!.padStart(2, '0')]
      : [];
  if (!y || !m || !d) return null;
  const month = Number(m);
  const day = Number(d);
  return month >= 1 && month <= 12 && day >= 1 && day <= 31 ? `${y}-${m}-${d}` : null;
}

export interface QueryOptions {
  /** The user holds the sealed read: sealed entries are not pre-filtered out. */
  readonly sealedRead: boolean;
  /**
   * Increment 172 (CJAMS "Show Expunged Cases"): the user holds the expunged read and asked for
   * expunged CPS cases; otherwise entries with status `expunged` are left out.
   */
  readonly showExpunged?: boolean;
}

/** The OpenSearch query for the text. */
export function buildQuery(raw: string, options: QueryOptions): Record<string, unknown> {
  const q = raw.trim();
  const words = q.split(/\s+/).filter(Boolean);
  const dates = [...new Set(words.map(asDate).filter((d): d is string => d !== null))];
  const nameText = words.filter((w) => asDate(w) === null).join(' ');
  const hashes = [...new Set([q, ...words].filter((v) => normId(v).length >= 2).map(idHash))];
  const filter = [
    ...(options.sealedRead ? [] : [{ bool: { must_not: { term: { 'acl.sealed': true } } } }]),
    ...(options.showExpunged ? [] : [{ bool: { must_not: { term: { status: 'expunged' } } } }]),
  ];
  const byDate = dates.length
    ? [{ constant_score: { filter: { terms: { birthDates: dates } }, boost: SCORE.birthDate } }]
    : [];
  const byText = nameText
    ? [
        { constant_score: { filter: { terms: { idHashes: hashes } }, boost: SCORE.identifier } },
        {
          constant_score: {
            filter: { term: { 'names.raw': nameText.toLowerCase() } },
            boost: SCORE.exactName,
          },
        },
        { match: { names: { query: nameText, operator: 'and', boost: SCORE.allNames } } },
        {
          match: {
            names: {
              query: nameText,
              operator: 'and',
              fuzziness: 'AUTO',
              prefix_length: 1,
              boost: SCORE.fuzzyName,
            },
          },
        },
        { multi_match: { query: nameText, operator: 'and', fields: ['title^2', 'summary', 'text'] } },
      ]
    : [];
  if (!byText.length) return { bool: { filter, must: byDate.length ? byDate : [{ match_none: {} }] } };
  return {
    bool: {
      filter,
      must: [{ bool: { should: byText, minimum_should_match: 1 } }],
      should: byDate,
    },
  };
}

/** Index settings and mapping (one index per tenant and entity type; ADR-0008). */
export const INDEX_BODY = {
  settings: {
    number_of_shards: 1,
    analysis: {
      analyzer: {
        name_text: { type: 'custom', tokenizer: 'standard', filter: ['lowercase', 'asciifolding'] },
      },
      normalizer: { name_key: { type: 'custom', filter: ['lowercase', 'asciifolding'] } },
    },
  },
  mappings: {
    dynamic: 'strict',
    properties: {
      kind: { type: 'keyword' },
      id: { type: 'keyword' },
      subjectType: { type: 'keyword' },
      title: { type: 'text', analyzer: 'name_text' },
      summary: { type: 'text' },
      names: {
        type: 'text',
        analyzer: 'name_text',
        fields: { raw: { type: 'keyword', normalizer: 'name_key' } },
      },
      idHashes: { type: 'keyword' },
      birthDates: { type: 'keyword' },
      text: { type: 'text' },
      status: { type: 'keyword' },
      link: { type: 'keyword', index: false },
      acl: {
        properties: {
          orgUnitId: { type: 'keyword' },
          assigneeIds: { type: 'keyword' },
          restricted: { type: 'boolean' },
          sealed: { type: 'boolean' },
        },
      },
      indexedAt: { type: 'long' },
    },
  },
} as const;
