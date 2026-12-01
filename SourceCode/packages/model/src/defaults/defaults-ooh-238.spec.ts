import { evaluate } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import { PRODUCT_DEFAULTS } from './index.js';

const table = (key: string) => PRODUCT_DEFAULTS.codeTables.find((t) => t.key === key)!;
const rule = (key: string) => PRODUCT_DEFAULTS.rules.find((r) => r.key === key)!;
const workflow = (key: string) => PRODUCT_DEFAULTS.workflows.find((w) => w.key === key)!;

/** Increment 238 (OOH-42..44, part B13): purchase authorization request, routing and approvals. */
describe('increment 238 purchase authorization defaults', () => {
  it('OOH-43 / Q-A3: under $1,000 supervisor then finance; $1,000 or more adds the agency director', () => {
    const chain = rule('finance.purchase-authorization-chain');
    expect(chain.version).toBe(3);
    const levels = (amountCents: number) => evaluate(chain, { amountCents }).outputs[0]?.['levels'];
    expect(levels(99_999)).toBe('supervisor,fiscal,payment');
    expect(levels(100_000)).toBe('supervisor,director,fiscal,payment');
    expect(levels(5_000_000)).toBe('supervisor,director,fiscal,payment');
  });

  it('every chain level has its approve action, and Save, Send and Deny are workflow steps', () => {
    const wf = workflow('finance.purchase-authorization');
    expect(wf.version).toBe(3);
    const actions = wf.transitions.map((t) => t.action);
    for (const level of ['supervisor', 'manager', 'director', 'fiscal', 'payment'])
      expect(actions).toContain(`approve-${level}`);
    expect(actions).toEqual(expect.arrayContaining(['submit', 'deny', 'issue', 'return', 'cancel']));
    expect(wf.states.map((s) => s.key)).toEqual(expect.arrayContaining(['draft', 'denied']));
  });

  it('OOH-42 / OOH-44: the status labels by status and waiting level', () => {
    const status = rule('finance.purchase-authorization-status');
    const label = (s: string, level = '') => evaluate(status, { status: s, level }).outputs[0]?.['label'];
    expect(label('submitted', 'supervisor')).toBe('Forwarded to case supervisor');
    expect(label('submitted', 'director')).toBe('Forwarded to agency director');
    expect(label('submitted', 'fiscal')).toBe('Forwarded to funding approval');
    expect(label('submitted', 'payment')).toBe('Forwarded to payment approval');
    expect(label('approved')).toBe('Approved');
    expect(label('denied')).toBe('Denied');
    expect(label('draft')).toBe('Saved, not sent');
  });

  it('OOH-42: a default supervisor note and the fiscal category at request time', () => {
    const settings = rule('finance.purchase-authorization-settings');
    const value = (setting: string) => evaluate(settings, { setting }).outputs[0]?.['value'];
    expect(String(value('default-supervisor-note'))).toMatch(/^Please review/);
    expect(value('fiscal-category-at-request')).toBe('yes');
  });

  it('Q-A6: generic fiscal category placeholders, and the invoice document category', () => {
    expect(table('fiscal-category').values.map((v) => v.key)).toEqual([
      'child-care',
      'transportation',
      'clothing',
      'other',
    ]);
    expect(table('document-category').values).toContainEqual({
      key: 'purchase-invoices',
      label: 'Purchase Authorization/Invoice/Receipts',
    });
  });
});
