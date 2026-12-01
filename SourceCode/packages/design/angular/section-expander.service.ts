import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';

/**
 * Section expanders on long pages (product owner, 2026-11-09: "add an expander wherever there is a
 * lot on the page and the scroll keeps going down").
 *
 * When a record section (a tab panel, or the page's main area) is more than two windows tall and
 * holds two or more sections, each section gets a chevron button before its title that hides or
 * shows the section's content, and three or more sections get "Expand all" / "Collapse all".
 * A section is a card with a header (`section.ds-card > header`) or a block titled by its first
 * heading (`section > h3:first-child`). Everything starts open: nothing is hidden unless the user
 * closes it, and a closed section is remembered for this browser (per page and title).
 *
 * The button sits beside the heading, never inside it, so each heading keeps its accessible name.
 * Its name is "Collapse" / "Expand", described by the section's heading, and it states `aria-expanded`. A page opts out with
 * `data-sx="off"` on any ancestor; a section opts out with `data-sx="off"` on itself.
 */
const LONG_RATIO = 2;
const MIN_SECTIONS = 2;
const BULK_MIN = 3;
const OWN = '.ds-sx-toggle, .ds-sx-bar';
const STORE = 'ccwis.sx';

@Injectable({ providedIn: 'root' })
export class SectionExpanderService {
  private readonly document = inject(DOCUMENT);
  private started = false;
  private queued = false;
  private seq = 0;
  private closed: Record<string, true> = {};

  start(): void {
    if (this.started) return;
    this.started = true;
    try {
      this.closed = JSON.parse(this.document.defaultView?.localStorage.getItem(STORE) ?? '{}') ?? {};
    } catch {
      this.closed = {};
    }
    const doc = this.document;
    doc.defaultView?.addEventListener('resize', () => this.queue());
    new MutationObserver((records) => {
      if (records.some((r) => !this.ours(r))) this.queue();
    }).observe(doc.body, { childList: true, subtree: true });
    this.queue();
  }

  private ours(r: MutationRecord): boolean {
    const own = (n: Node): boolean => n instanceof Element && (n.matches(OWN) || !!n.closest(OWN));
    if (r.target instanceof Element && r.target.closest(OWN)) return true;
    const nodes = [...Array.from(r.addedNodes), ...Array.from(r.removedNodes)];
    return nodes.length > 0 && nodes.every(own);
  }

  private queue(): void {
    if (this.queued) return;
    this.queued = true;
    setTimeout(() => {
      this.queued = false;
      this.scan();
    }, 300);
  }

  private scan(): void {
    const doc = this.document;
    const main = doc.querySelector('main');
    if (!main) return;
    const vh = doc.defaultView?.innerHeight ?? 800;
    this.cardFieldsets(doc);
    const panels = Array.from(main.querySelectorAll<HTMLElement>('[role="tabpanel"]')).filter(
      (p) => !p.parentElement?.closest('[role="tabpanel"]'),
    );
    for (const scope of panels.length ? panels : [main]) {
      if (scope.closest('[data-sx="off"], [role="dialog"], dialog') || !scope.offsetHeight) continue;
      const sections = this.sectionsOf(scope);
      const long = scope.scrollHeight > vh * LONG_RATIO;
      // Once a page has toggles it keeps them (closing sections makes it short again).
      const has = sections.some((s) => s.classList.contains('ds-sx'));
      if ((!long && !has) || sections.length < MIN_SECTIONS) {
        // Client report 2026-11-17: a panel reused for a short section (e.g. Completion after a long
        // one) kept the Expand / Collapse sections bar with nothing to act on. It goes with the need.
        scope.querySelector(':scope > .ds-sx-bar')?.remove();
        continue;
      }
      for (const s of sections) this.enhance(s);
      this.bulk(
        scope,
        sections.filter((s) => s.classList.contains('ds-sx')),
      );
    }
  }

  /**
   * Bordered groups as cards (product owner, 2026-11-09): a fieldset that draws a border with its
   * legend sitting in a notch of that border is marked .ds-fs-card, which styles the legend as the
   * card's header bar (refresh.css section 35). Groups without a border (plain radio and checkbox
   * groups) and groups with their own header look (.ds-form-panel, .ds-fg, .ds-form-section) are
   * left as they are.
   */
  private cardFieldsets(doc: Document): void {
    // An expander group (FormAssistService's .ds-fg) has its own header bar: never a card too.
    doc.querySelectorAll('fieldset.ds-fs-card.ds-fg').forEach((fs) => fs.classList.remove('ds-fs-card'));
    for (const fs of Array.from(
      doc.querySelectorAll<HTMLFieldSetElement>(
        'main fieldset:not(.ds-fs-card, .ds-form-panel, .ds-fg, .ds-form-section), [role="dialog"] fieldset:not(.ds-fs-card, .ds-form-panel, .ds-fg, .ds-form-section)',
      ),
    )) {
      const legend = fs.querySelector<HTMLElement>(':scope > legend');
      if (!legend || !fs.offsetHeight || fs.closest('[data-sx="off"]')) continue;
      const st = getComputedStyle(fs);
      const bordered = parseFloat(st.borderTopWidth) > 0 && st.borderTopStyle !== 'none';
      if (bordered && getComputedStyle(legend).float === 'none') fs.classList.add('ds-fs-card');
    }
  }

  /** The sections of a scope: cards with a header and blocks titled by their first heading. */
  private sectionsOf(scope: HTMLElement): HTMLElement[] {
    const tagged = Array.from(
      scope.querySelectorAll<HTMLElement>(
        'section.ds-card:has(> header :is(h2, h3, h4)), section:not(.ds-card):has(> :is(h2, h3, h4):first-child), section:not(.ds-card):has(> .head:first-child > :is(h2, h3, h4))',
      ),
    );
    // A component whose first part is its heading (e.g. the plan's goals, objectives and actions).
    const hosts = Array.from(scope.querySelectorAll<HTMLElement>(':is(h2, h3):first-child'))
      .map((h) => h.parentElement)
      .filter((p): p is HTMLElement => !!p && p.tagName.includes('-') && p.childElementCount > 1);
    return [...tagged, ...hosts].filter(
      (s) => !s.closest('[data-sx="off"], [role="dialog"], dialog, form') && s.offsetParent !== null,
    );
  }

  /** The row that holds the title and the toggle: a card header, a head row, or the heading itself. */
  private headOf(s: HTMLElement): HTMLElement | null {
    return s.querySelector<HTMLElement>(':scope > header, :scope > .head:first-child');
  }

  private titleOf(s: HTMLElement): HTMLElement | null {
    return s.querySelector<HTMLElement>(
      ':scope > header :is(h2, h3, h4), :scope > .head:first-child > :is(h2, h3, h4), :scope > :is(h2, h3, h4):first-child',
    );
  }

  private keyOf(title: string): string {
    const path = (this.document.defaultView?.location.pathname ?? '').replace(/[0-9a-f-]{36}/g, ':id');
    return `${path}|${title}`;
  }

  private enhance(s: HTMLElement): void {
    if (s.classList.contains('ds-sx')) return;
    const heading = this.titleOf(s);
    if (!heading) return;
    const title = (heading.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (!title) return;
    s.classList.add('ds-sx');
    s.id ||= `ds-sx-${++this.seq}`;
    const b = this.document.createElement('button');
    b.type = 'button';
    b.className = 'ds-sx-toggle';
    b.setAttribute('aria-controls', s.id);
    // Named Collapse / Expand, described by the section's heading: the name never repeats the title, so
    // the page's own buttons keep unique names (e.g. a 'Service Plan Versions' button in that section).
    heading.id ||= `${s.id}-h`;
    b.setAttribute('aria-describedby', heading.id);
    b.dataset['title'] = title;
    b.addEventListener('click', () => this.set(s, !s.classList.contains('ds-sx-collapsed'), true));
    const header = this.headOf(s);
    if (header) header.prepend(b);
    else s.insertBefore(b, heading);
    this.set(s, !!this.closed[this.keyOf(title)], false);
  }

  private set(s: HTMLElement, collapsed: boolean, remember: boolean): void {
    s.classList.toggle('ds-sx-collapsed', collapsed);
    const b = s.querySelector<HTMLButtonElement>(
      ':scope > .ds-sx-toggle, :scope > :is(header, .head) > .ds-sx-toggle',
    );
    if (!b) return;
    const title = b.dataset['title'] ?? '';
    b.setAttribute('aria-expanded', String(!collapsed));
    b.setAttribute('aria-label', collapsed ? 'Expand' : 'Collapse');
    b.title = `${collapsed ? 'Expand' : 'Collapse'}: ${title}`;
    if (!remember) return;
    const key = this.keyOf(title);
    if (collapsed) this.closed[key] = true;
    else delete this.closed[key];
    try {
      this.document.defaultView?.localStorage.setItem(STORE, JSON.stringify(this.closed));
    } catch {
      /* Storage unavailable: the choice lasts for this page only. */
    }
  }

  private bulk(scope: HTMLElement, sections: HTMLElement[]): void {
    const existing = scope.querySelector<HTMLElement>(':scope > .ds-sx-bar');
    if (sections.length < BULK_MIN) {
      existing?.remove();
      return;
    }
    if (existing) return;
    const bar = this.document.createElement('div');
    bar.className = 'ds-sx-bar';
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', 'Sections on this page');
    for (const [text, collapsed] of [
      ['Expand sections', false],
      ['Collapse sections', true],
    ] as const) {
      const b = this.document.createElement('button');
      b.type = 'button';
      b.className = 'ds-btn small link';
      b.textContent = text;
      b.addEventListener('click', () => {
        for (const s of this.sectionsOf(scope))
          if (s.classList.contains('ds-sx')) this.set(s, collapsed, true);
      });
      bar.append(b);
    }
    scope.prepend(bar);
  }
}
