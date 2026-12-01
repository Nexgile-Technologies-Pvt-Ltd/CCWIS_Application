import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { ToastService } from './toast.component';

/**
 * UI refresh 2026-11: help on every form in the app, started once by the app shell, without
 * changing any form's own logic, buttons or fields.
 *
 * - The form's OWN Save/Submit row sticks to the bottom of the window while the form is on screen
 *   (no copy of the button is made), with a status line in it: "N required fields left" and a link
 *   to the next required field.
 * - Long forms keep Submit enabled (product owner, 2026-11-09): a click with required fields empty
 *   shows a "Required fields missing (N)" toast while the form highlights them as it always does.
 * - Each multi-field group (a fieldset with a legend and several fields) gets an expand/collapse
 *   toggle beside its legend (not inside it, so the group's name is unchanged) and its status;
 *   the status line offers Expand all / Collapse all. Groups start open: nothing is hidden unless
 *   the user chooses.
 * - Unified pass (U-EXPAND): a page may mark a short group as one (`data-fg`), keep a fieldset out
 *   (`data-fg="off"`) or start a supplementary group closed (`data-fg-start="collapsed"`; a group
 *   with required fields left always starts open). The user's open/closed choice per group is kept
 *   while they move around the page. On Save the groups with a problem open (the others close again),
 *   their fields are highlighted, and the first one is brought into view.
 *
 * A field is required when it has `required` / `aria-required="true"`, or its label or group
 * legend carries the "(required)" marker (`.ds-req` / `.req`).
 */
interface ReqField {
  readonly key: string;
  readonly label: string;
  readonly el: HTMLElement;
  readonly filled: boolean;
}

/** A form at least this much taller than the window counts as long without being focused. */
const LONG_FORM_RATIO = 1.25;
const CONTROL =
  'input:not([type=hidden]):not([type=button]):not([type=submit]):not([type=reset]), select, textarea';
const OWN = '.ds-assist-status, .ds-fg-toggle, .ds-dp-pop, ds-toast-host';

@Injectable({ providedIn: 'root' })
export class FormAssistService {
  private readonly document = inject(DOCUMENT);
  private readonly toasts = inject(ToastService);
  private started = false;
  private scanQueued = false;
  private form: HTMLElement | null = null;
  private row: HTMLElement | null = null;
  private status: HTMLElement | null = null;
  /** The last form the user focused, outside dialogs. */
  private active: HTMLElement | null = null;
  /** The user's open (false) / closed (true) choice per page and group name. */
  private readonly remembered = new Map<string, boolean>();
  /** Fields highlighted after a Save, and the element that carries the highlight. */
  private readonly marks = new Map<HTMLElement, HTMLElement>();
  /** Groups closed by the default rule (not by the user), reopened if they gain required fields. */
  private readonly autoClosed = new WeakSet<HTMLFieldSetElement>();

  start(): void {
    if (this.started) return;
    this.started = true;
    const doc = this.document;
    const queue = (): void => this.queueScan();
    doc.addEventListener(
      'focusin',
      (e) => {
        const f = (e.target as HTMLElement | null)?.closest?.('form') as HTMLElement | null;
        if (f && !f.closest('[role="dialog"], dialog') && f !== this.active) {
          this.active = f;
          queue();
        }
      },
      true,
    );
    doc.addEventListener('input', queue, true);
    doc.addEventListener('change', queue, true);
    doc.addEventListener('click', (e) => this.onSubmitClick(e), true);
    doc.defaultView?.addEventListener('resize', queue);
    // Re-scan when the page changes, but not for this service's own nodes (that would loop).
    new MutationObserver((records) => {
      if (records.some((r) => !this.ours(r))) queue();
    }).observe(doc.body, { childList: true, subtree: true });
  }

  /** A DOM change made by this service (or the date picker / toasts), which needs no re-scan. */
  private ours(r: MutationRecord): boolean {
    const isOwn = (n: Node): boolean => (n instanceof Element ? n.matches(OWN) || !!n.closest(OWN) : false);
    if (r.target instanceof Element && r.target.closest(OWN)) return true;
    const nodes = [...Array.from(r.addedNodes), ...Array.from(r.removedNodes)];
    return nodes.length > 0 && nodes.every(isOwn);
  }

  private queueScan(): void {
    if (this.scanQueued) return;
    this.scanQueued = true;
    setTimeout(() => {
      this.scanQueued = false;
      this.scan();
    }, 250);
  }

  /* ---------- required fields ---------- */

  private labelOf(el: HTMLElement): string {
    const fs = el.closest('fieldset');
    const isGroup = el instanceof HTMLInputElement && (el.type === 'radio' || el.type === 'checkbox');
    const text =
      (isGroup ? fs?.querySelector('legend')?.textContent : null) ??
      (el.id ? this.document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent : null) ??
      el.closest('label')?.textContent ??
      el.getAttribute('aria-label') ??
      'A required field';
    return text
      .replace(/\(required\)|\*/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private isRequired(el: HTMLElement): boolean {
    if ((el as HTMLInputElement).required || el.getAttribute('aria-required') === 'true') return true;
    const label = el.id ? this.document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null;
    if (label?.querySelector('.ds-req, .req')) return true;
    const fs = el.closest('fieldset');
    const legend = fs?.querySelector(':scope > legend');
    if (!legend?.querySelector('.ds-req, .req')) return false;
    // CW-ASMT-005: in a question's own fieldset (its Yes/No choices), a box with its own label beside
    // the choices (e.g. "Reason") is not the question: the legend's "(required)" is for the choices.
    // (Worker safety showed "4 required left" with all four questions answered: the four reasons.)
    const choice = el instanceof HTMLInputElement && (el.type === 'radio' || el.type === 'checkbox');
    const choices = Array.from(
      fs?.querySelectorAll('input[type="radio"], input[type="checkbox"]') ?? [],
    ).filter((c) => c.closest('fieldset') === fs);
    return choice || !label || choices.length === 0;
  }

  private isVisible(el: HTMLElement): boolean {
    return !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
  }

  private filled(el: HTMLElement, scope: HTMLElement): boolean {
    if (el instanceof HTMLInputElement && (el.type === 'radio' || el.type === 'checkbox')) {
      const group = el.name
        ? scope.querySelectorAll<HTMLInputElement>(`input[name="${CSS.escape(el.name)}"]`)
        : (el.closest('fieldset')?.querySelectorAll<HTMLInputElement>('input') ?? []);
      return Array.from(group).some((x) => x.checked);
    }
    if (el instanceof HTMLSelectElement) {
      const first = el.options[0];
      const placeholder =
        !!first && (first.value === '' || /select|choose|null/i.test(first.value + first.text));
      return el.value !== '' && !(placeholder && el.selectedIndex === 0);
    }
    return ((el as HTMLInputElement).value ?? '').trim() !== '';
  }

  /** The required fields of a form, one per radio/checkbox group (by name, else by fieldset). */
  private required(scope: HTMLElement): ReqField[] {
    const out: ReqField[] = [];
    const seen = new Set<string>();
    const groupIds = new Map<Element, number>();
    scope.querySelectorAll<HTMLElement>(CONTROL).forEach((el, i) => {
      // A field inside a closed group still counts (it is only folded away, not hidden by the form).
      const shown = this.isVisible(el) || !!el.closest('fieldset.ds-fg-collapsed');
      if ((el as HTMLInputElement).disabled || !shown || !this.isRequired(el)) return;
      const input = el as HTMLInputElement;
      let key = `c:${el.id || i}`;
      if (input.type === 'radio' || input.type === 'checkbox') {
        const fs = el.closest('fieldset');
        if (input.name) key = `g:${input.name}`;
        else if (fs) {
          if (!groupIds.has(fs)) groupIds.set(fs, groupIds.size);
          key = `f:${groupIds.get(fs)}`;
        } else key = `g:${i}`;
      }
      if (seen.has(key)) return;
      seen.add(key);
      out.push({ key, label: this.labelOf(el), el, filled: this.filled(el, scope) });
    });
    return out;
  }

  private goTo(f: ReqField): void {
    const fs = f.el.closest('fieldset.ds-fg-collapsed');
    if (fs) this.setCollapsed(fs as HTMLFieldSetElement, false);
    this.bringIntoView(f.el);
  }

  private bringIntoView(el: HTMLElement): void {
    const still = this.document.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' });
    setTimeout(() => el.focus({ preventScroll: true }), still ? 0 : 300);
  }

  /** Highlight an empty required field the form reported (its group box for a radio/checkbox). */
  private markMissing(el: HTMLElement): void {
    const choice = el instanceof HTMLInputElement && (el.type === 'radio' || el.type === 'checkbox');
    const box = choice
      ? (el.closest<HTMLElement>('fieldset:not(.ds-fg), [role="radiogroup"]') ??
        el.closest('label')?.parentElement ??
        null)
      : null;
    const target = box ?? el;
    target.classList.add('ds-assist-missing');
    this.marks.set(el, target);
  }

  /** Drop the highlight of fields filled in since (or gone). */
  private clearMarks(scope: HTMLElement): void {
    for (const [el, target] of this.marks) {
      if (!el.isConnected || (scope.contains(el) && this.filled(el, scope))) {
        target.classList.remove('ds-assist-missing');
        this.marks.delete(el);
      }
    }
  }

  /* ---------- the long form and its own button row ---------- */

  private submitOf(scope: HTMLElement): HTMLButtonElement | null {
    const buttons = Array.from(scope.querySelectorAll<HTMLButtonElement>('button')).filter((b) =>
      this.isVisible(b),
    );
    return (
      buttons.filter((b) => b.type === 'submit').pop() ??
      buttons.filter((b) => b.classList.contains('primary') && b.classList.contains('ds-btn')).pop() ??
      null
    );
  }

  private scan(): void {
    const doc = this.document;
    const vh = doc.defaultView?.innerHeight ?? 800;
    const main = doc.querySelector('main') ?? doc.body;
    const long = Array.from(main.querySelectorAll<HTMLElement>('form')).filter(
      (f) =>
        this.isVisible(f) &&
        !f.closest('[role="dialog"], dialog, [data-assist="off"]') &&
        f.offsetHeight > vh * LONG_FORM_RATIO,
    );
    // The form being worked in wins; otherwise the tallest form longer than the window.
    // A page can switch the helper off for its forms (data-assist="off", e.g. the design-system gallery).
    const active =
      this.active?.isConnected && this.isVisible(this.active) && !this.active.closest('[data-assist="off"]')
        ? this.active
        : null;
    const form = active ?? long.sort((a, b) => b.offsetHeight - a.offsetHeight)[0] ?? null;
    const submit = form ? this.submitOf(form) : null;
    // The row that holds the form's button; it must sit inside the form for `sticky` to work.
    // It must be a button row, not a whole section that happens to hold the button (a sticky
    // section taller than the window would cover the form).
    const parent = submit?.parentElement ?? null;
    const row =
      parent && parent !== form && form?.contains(parent) && parent.offsetHeight <= vh * 0.4 ? parent : null;
    // Field groups (section panels with expanders) on every long form, whatever its button layout.
    for (const f of new Set([...long, ...(form ? [form] : [])])) this.groups(f);
    if (!form || !row) {
      this.detach();
      return;
    }
    if (row !== this.row) this.attach(form, row);
    this.groups(form);
    this.clearMarks(form);
    this.render();
  }

  private attach(form: HTMLElement, row: HTMLElement): void {
    this.detach();
    this.form = form;
    this.row = row;
    row.classList.add('ds-sticky-actions');
    const status = this.document.createElement('p');
    status.className = 'ds-assist-status';
    status.setAttribute('aria-live', 'polite');
    status.addEventListener('click', (e) => this.onStatusClick(e));
    row.insertBefore(status, row.firstChild);
    this.status = status;
  }

  private detach(): void {
    this.row?.classList.remove('ds-sticky-actions');
    this.status?.remove();
    this.form = null;
    this.row = null;
    this.status = null;
  }

  private render(): void {
    const form = this.form;
    const status = this.status;
    if (!form || !status) return;
    const req = this.required(form);
    const missing = req.filter((f) => !f.filled);
    const groups = form.querySelectorAll('fieldset.ds-fg').length;
    const parts: string[] = [];
    if (req.length) {
      const pct = Math.round(((req.length - missing.length) / req.length) * 100);
      parts.push(
        `<span class="ds-assist-prog" aria-hidden="true"><span style="width:${pct}%"></span></span>`,
        `<span class="ds-assist-count${missing.length ? '' : ' ok'}">${
          missing.length
            ? `${missing.length} required field${missing.length === 1 ? '' : 's'} left`
            : 'All required fields done'
        }</span>`,
      );
      if (missing.length)
        parts.push('<a href="#" class="ds-assist-link" data-a="next">Go to the next one</a>');
    }
    if (groups >= 2)
      parts.push(
        '<button type="button" class="ds-assist-link" data-a="expand">Expand all groups</button>',
        '<button type="button" class="ds-assist-link" data-a="collapse">Collapse all groups</button>',
      );
    const html = parts.join('');
    if (status.dataset['html'] !== html) {
      status.dataset['html'] = html;
      status.innerHTML = html;
    }
    status.hidden = !html;
  }

  private onStatusClick(e: MouseEvent): void {
    const a = (e.target as HTMLElement).closest<HTMLElement>('[data-a]')?.dataset['a'];
    const form = this.form;
    if (!a || !form) return;
    e.preventDefault();
    const first = this.required(form).find((f) => !f.filled);
    if (a === 'next' && first) this.goTo(first);
    if (a === 'expand' || a === 'collapse')
      form
        .querySelectorAll<HTMLFieldSetElement>('fieldset.ds-fg')
        .forEach((fs) => this.setCollapsed(fs, a === 'collapse', true));
  }

  /**
   * A click on a long form's own Submit: once the form has run its own checks, a toast counts the
   * fields it actually highlighted. It no longer counts every empty required box on the page: a long
   * page can hold other forms (e.g. "search to add a person") whose required fields do not block this
   * save, and a successful save must not be followed by a "Required fields missing" error.
   */
  private onSubmitClick(e: MouseEvent): void {
    const form = this.form;
    const btn = (e.target as HTMLElement | null)?.closest?.('button') as HTMLButtonElement | null;
    // Any submit of the long form (e.g. "Submit for approval" next to "Save as draft"); the toast
    // below only appears when the form really highlighted fields, so this cannot raise a false alarm.
    if (!form || !btn || btn.disabled || !form.contains(btn)) return;
    if (btn.type !== 'submit' && btn !== this.submitOf(form)) return;
    // Open every closed group first, so the form's own checks see (and can focus) every field.
    const closed = Array.from(form.querySelectorAll<HTMLFieldSetElement>('fieldset.ds-fg-collapsed'));
    closed.forEach((fs) => this.setCollapsed(fs, false));
    // The form marks its invalid fields (aria-invalid) during its own submit handling; check after it.
    setTimeout(() => {
      if (!form.isConnected) return;
      const marked = Array.from(
        form.querySelectorAll<HTMLElement>('input, select, textarea, fieldset, [role="radiogroup"]'),
      ).filter(
        (el) =>
          el.getAttribute('aria-invalid') === 'true' &&
          this.isVisible(el) &&
          // a group and its own controls count once
          !el.parentElement?.closest('[aria-invalid="true"]'),
      );
      // A form that lists its problems in an error summary instead (no per-field marks): its empty
      // required fields are the ones it reported.
      const summary = !marked.length && !!form.querySelector('.alert-error, [role="alert"]');
      const missing = summary
        ? this.required(form)
            .filter((f) => !f.filled)
            .map((f) => f.el)
        : [];
      missing.forEach((el) => this.markMissing(el));
      const problems = [...marked, ...missing];
      // Groups the user had closed close again unless they hold a problem.
      for (const fs of closed) if (!problems.some((el) => fs.contains(el))) this.setCollapsed(fs, true);
      this.groups(form);
      const n = problems.length;
      if (!n) return;
      this.toasts.error({
        title: `Required field${n === 1 ? '' : 's'} missing (${n})`,
        body: 'The missing fields are highlighted in the form.',
      });
      const focused = this.document.activeElement as HTMLElement | null;
      if (!focused || !problems.some((el) => el === focused || el.contains(focused))) {
        const first = [...problems].sort((x, y) =>
          x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
        )[0];
        if (first) this.bringIntoView(first);
      }
    }, 300);
  }

  /* ---------- expandable field groups ---------- */

  /** Fieldsets with a legend and at least three fields (a radio/checkbox group counts as one field). */
  private isGroup(fs: HTMLFieldSetElement): boolean {
    const flag = fs.dataset['fg'];
    if (flag === 'off') return false;
    if (!fs.querySelector(':scope > legend')?.textContent?.trim()) return false;
    if (flag !== undefined) return true;
    const textLike = Array.from(fs.querySelectorAll<HTMLInputElement>(CONTROL)).filter(
      (c) => c.type !== 'radio' && c.type !== 'checkbox',
    ).length;
    const fields = textLike + fs.querySelectorAll('fieldset').length;
    // A section holding required fields is a group from two fields (one question stays a field).
    return fields >= 3 || (fields >= 2 && this.required(fs).length > 0);
  }

  private groups(form: HTMLElement): void {
    const candidates = Array.from(form.querySelectorAll<HTMLFieldSetElement>('fieldset')).filter((fs) =>
      this.isGroup(fs),
    );
    const sets = candidates.filter((fs) => !candidates.some((o) => o !== fs && o.contains(fs)));
    if (sets.length < 2) return;
    for (const fs of sets) {
      const legend = fs.querySelector<HTMLElement>(':scope > legend');
      if (!legend) continue;
      const name = this.nameOf(legend);
      const req = this.required(fs);
      const left = req.filter((f) => !f.filled).length;
      let toggle = fs.querySelector<HTMLButtonElement>(':scope > .ds-fg-toggle');
      if (!toggle) {
        fs.classList.add('ds-fg');
        toggle = this.document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'ds-fg-toggle';
        toggle.setAttribute('aria-expanded', 'true');
        toggle.innerHTML =
          '<span class="ds-fg-status"></span><span class="ds-fg-chev" aria-hidden="true"></span>';
        toggle.addEventListener('click', () =>
          this.setCollapsed(fs, !fs.classList.contains('ds-fg-collapsed'), true),
        );
        // Beside the legend, not inside it: the group's accessible name stays the legend's text.
        legend.insertAdjacentElement('afterend', toggle);
        // The user's earlier choice on this page; else a supplementary group starts closed unless
        // it still has required fields to answer.
        const saved = this.remembered.get(this.keyOf(name));
        if (saved ?? (fs.dataset['fgStart'] === 'collapsed' && left === 0)) {
          this.setCollapsed(fs, true);
          if (saved === undefined) this.autoClosed.add(fs);
        }
      } else if (left && this.autoClosed.has(fs)) {
        // Closed by default, but its questions became required (the form's rules load later): open it.
        this.autoClosed.delete(fs);
        this.setCollapsed(fs, false);
      }
      // The heading itself shows a section with required answers left (or all done).
      fs.classList.toggle('ds-fg-req-left', left > 0);
      fs.classList.toggle('ds-fg-req-done', req.length > 0 && left === 0);
      const statusEl = toggle.querySelector<HTMLElement>('.ds-fg-status');
      if (statusEl) {
        statusEl.textContent = req.length ? (left ? `${left} required left` : 'Required done') : '';
        statusEl.className = `ds-fg-status${req.length ? (left ? ' left' : ' ok') : ''}`;
      }
      toggle.setAttribute(
        'aria-label',
        `${fs.classList.contains('ds-fg-collapsed') ? 'Show' : 'Hide'} the fields of ${name}`,
      );
    }
  }

  private nameOf(legend: HTMLElement): string {
    return (legend.textContent ?? '')
      .replace(/\(required\)|\*/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private keyOf(name: string): string {
    return `${this.document.defaultView?.location.pathname ?? ''}|${name}`;
  }

  /** `remember`: the user's own choice (kept for this page while they work in it). */
  private setCollapsed(fs: HTMLFieldSetElement, collapsed: boolean, remember = false): void {
    fs.classList.toggle('ds-fg-collapsed', collapsed);
    const toggle = fs.querySelector(':scope > .ds-fg-toggle');
    toggle?.setAttribute('aria-expanded', String(!collapsed));
    const legend = fs.querySelector<HTMLElement>(':scope > legend');
    if (legend && toggle) {
      const name = this.nameOf(legend);
      toggle.setAttribute('aria-label', `${collapsed ? 'Show' : 'Hide'} the fields of ${name}`);
      if (remember) {
        this.remembered.set(this.keyOf(name), collapsed);
        this.autoClosed.delete(fs);
      }
    }
  }
}
