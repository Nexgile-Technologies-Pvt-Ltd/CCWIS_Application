import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import {
  clampLocalDateTime,
  formatLocalDateTime,
  from12Hour,
  hourOptions,
  hourStep,
  type LocalDateTime,
  localDateTimeOf,
  minuteOptions,
  minuteStep,
  parseLocalDateTime,
  snapDown,
  stepHasSeconds,
  to12Hour,
  uses12HourClock,
} from './date-time-value';

/**
 * UI refresh 2026-11: one date picker for every `<input type="date">` in the app (engine forms and
 * hand-built screens alike), started once by the app shell. The browser's own picker makes a 1968
 * birth date hundreds of "previous month" clicks away and ignores the theme; this one has month and
 * year dropdowns, previous/next arrows, Today and Clear, greys out dates outside `min`/`max`, and
 * is drawn from the theme tokens (styles in `styles/refresh.css`, `.ds-dp-*`).
 *
 * - Typing in the field still works (the browser's MM/DD/YYYY segments); the calendar is extra.
 * - Opens on a click in the field or Alt+Down; Escape closes and returns focus to the field.
 * - A chosen day is written with the native value setter and `input` + `change` events, so
 *   reactive forms, ngModel and (change) handlers see it exactly as if it had been typed.
 * - Keyboard in the grid: arrows by day/week, Page Up/Down by month (Shift: by year), Home/End to
 *   the week's ends, Enter or Space to choose.
 *
 * Phase 2 (G): `<input type="datetime-local">` gets the same calendar plus a time row (hour, minute,
 * and AM/PM where the locale shows a 12-hour clock, as `shortDateTime` does; the lists follow the
 * field's `step`). A day click picks the date and moves to the hour; Set writes the value, Now writes
 * the current wall time. The value written is the native `YYYY-MM-DDTHH:mm` (seconds only for a
 * sub-minute `step`), kept inside `min`/`max`, with no time-zone conversion of any kind.
 */
const MONTHS = Array.from({ length: 12 }, (_, i) =>
  new Date(2000, i, 1).toLocaleString('en-US', { month: 'long' }),
);
const DOW = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

const pad = (n: number): string => String(n).padStart(2, '0');
const iso = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function parseIso(s: string | null | undefined): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s ?? '');
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}
/** Today at midnight (the convention of due.ts: no zero-argument Date in shared code). */
const today = (): Date => startOfDay(new Date(Date.now()));
function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

@Injectable({ providedIn: 'root' })
export class DatePickerService {
  private readonly document = inject(DOCUMENT);
  private started = false;
  private input: HTMLInputElement | null = null;
  private pop: HTMLDivElement | null = null;
  private view = new Date(Date.now());
  private focusDay: Date | null = null;
  /** datetime-local only: the picked day and time, written on Set. */
  private withTime = false;
  private pick: Date | null = null;
  private hour = 0;
  private minute = 0;
  private second = 0;

  /** Attaches the picker to every date field, now and later (event delegation on the document). */
  start(): void {
    if (this.started) return;
    this.started = true;
    const doc = this.document;
    doc.addEventListener('click', (e) => this.onClick(e), true);
    doc.addEventListener('keydown', (e) => this.onKeydown(e), true);
    doc.addEventListener('mousedown', (e) => this.onOutside(e), true);
    doc.defaultView?.addEventListener('resize', () => this.close(false));
    doc.addEventListener('scroll', (e) => this.onScroll(e), true);
    doc.addEventListener('input', (e) => this.onTyped(e), true);
  }

  private isDateField(t: EventTarget | null): t is HTMLInputElement {
    return (
      t instanceof HTMLInputElement &&
      (t.type === 'date' || t.type === 'datetime-local') &&
      !t.disabled &&
      !t.readOnly
    );
  }

  private onClick(e: MouseEvent): void {
    if (!this.isDateField(e.target)) return;
    // The browser's own picker stays closed; ours opens.
    e.preventDefault();
    if (this.input === e.target && this.pop) return;
    this.open(e.target);
  }

  private onKeydown(e: KeyboardEvent): void {
    if (this.isDateField(e.target) && e.altKey && e.key === 'ArrowDown') {
      e.preventDefault();
      this.open(e.target, true);
      return;
    }
    if (!this.pop) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.close(true);
      return;
    }
    if (e.key === 'Tab' && this.input === e.target) this.close(false);
    const day = (e.target as HTMLElement | null)?.closest?.('.ds-dp-day') as HTMLButtonElement | null;
    if (day && this.pop.contains(day)) this.onGridKey(e, day);
  }

  private onOutside(e: MouseEvent): void {
    if (!this.pop) return;
    const t = e.target as Node;
    if (this.pop.contains(t) || t === this.input) return;
    this.close(false);
  }

  private onScroll(e: Event): void {
    if (!this.pop || (e.target instanceof Node && this.pop.contains(e.target))) return;
    this.place();
  }

  private bounds(): { min: Date; max: Date } {
    const now = today();
    // A datetime-local min/max bounds the calendar by its date part; the time part is clamped on Set.
    const min = parseIso(this.input?.min?.slice(0, 10)) ?? new Date(now.getFullYear() - 120, 0, 1);
    const max = parseIso(this.input?.max?.slice(0, 10)) ?? new Date(now.getFullYear() + 20, 11, 31);
    return { min, max };
  }

  private open(input: HTMLInputElement, focusGrid = false): void {
    this.close(false);
    this.input = input;
    const { min, max } = this.bounds();
    const now = today();
    this.withTime = input.type === 'datetime-local';
    const sel = this.withTime ? this.readTime(input) : parseIso(input.value);
    const start = sel ?? (now >= min && now <= max ? now : now > max ? max : min);
    this.focusDay = start;
    this.view = new Date(start.getFullYear(), start.getMonth(), 1);
    const pop = this.document.createElement('div');
    pop.className = 'ds-dp-pop';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-modal', 'false');
    const label = input.labels?.[0]?.textContent?.replace(/\s+/g, ' ').trim();
    const what = this.withTime ? 'Choose a date and time' : 'Choose a date';
    pop.setAttribute('aria-label', `${what}${label ? ': ' + label : ''}`);
    if (this.withTime) pop.classList.add('ds-dp-with-time');
    pop.addEventListener('click', (e) => this.onPopClick(e));
    pop.addEventListener('change', (e) => this.onPopChange(e));
    // CPS-023 (client defects 2026-11): inside a modal dialog (e.g. Upload a document) everything
    // outside the dialog is inert and drawn under it, so the calendar opened behind the dialog and
    // could not be used. It goes inside the open dialog that holds the field.
    (input.closest<HTMLElement>('dialog[open]') ?? this.document.body).appendChild(pop);
    this.pop = pop;
    input.setAttribute('aria-expanded', 'true');
    this.render(focusGrid);
    this.place();
  }

  private close(returnFocus: boolean): void {
    if (!this.pop) return;
    this.pop.remove();
    this.pop = null;
    this.input?.setAttribute('aria-expanded', 'false');
    if (returnFocus) this.input?.focus();
    this.input = null;
  }

  private place(): void {
    if (!this.pop || !this.input) return;
    const r = this.input.getBoundingClientRect();
    const win = this.document.defaultView;
    const vh = win?.innerHeight ?? 800;
    const vw = win?.innerWidth ?? 1200;
    const h = this.pop.offsetHeight || 360;
    const w = this.pop.offsetWidth || 304;
    const below = r.bottom + 6 + h <= vh || r.top < h + 6;
    this.pop.style.top = `${Math.max(8, below ? r.bottom + 6 : r.top - h - 6)}px`;
    this.pop.style.left = `${Math.min(Math.max(8, r.left), vw - w - 8)}px`;
  }

  private choose(d: Date | null): void {
    this.write(d ? iso(d) : '');
  }

  /** Writes a value as if typed: native setter, then `input`, `change` and `blur`; closes. */
  private write(value: string): void {
    const input = this.input;
    if (!input) return;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    input.dispatchEvent(new Event('blur', { bubbles: false }));
    this.close(true);
  }

  private onPopClick(e: MouseEvent): void {
    const t = (e.target as HTMLElement).closest('button');
    if (!t || t.disabled) return;
    e.preventDefault();
    if (t.dataset['nav']) {
      this.view = new Date(this.view.getFullYear(), this.view.getMonth() + Number(t.dataset['nav']), 1);
      this.focusDay = null;
      this.render(false);
      (this.pop?.querySelector(`[data-nav="${t.dataset['nav']}"]`) as HTMLElement | null)?.focus();
    } else if (t.dataset['d'] && this.withTime) {
      // Picking a day keeps the picker open; focus moves on to the hour.
      this.pick = parseIso(t.dataset['d']);
      this.focusDay = this.pick;
      this.render(false);
      (this.pop?.querySelector('[data-s="h"]') as HTMLElement | null)?.focus();
    } else if (t.dataset['d']) {
      this.choose(parseIso(t.dataset['d']));
    } else if (t.dataset['act'] === 'today') {
      this.choose(today());
    } else if (t.dataset['act'] === 'now') {
      this.writeTime(localDateTimeOf(new Date(Date.now())), true);
    } else if (t.dataset['act'] === 'set' && this.pick) {
      const p = this.pick;
      this.writeTime({
        year: p.getFullYear(),
        month: p.getMonth() + 1,
        day: p.getDate(),
        hour: this.hour,
        minute: this.minute,
        second: this.second,
      });
    } else if (t.dataset['act'] === 'clear') {
      this.choose(null);
    }
  }

  /** The step-derived option lists for the time row of the open field. */
  private timeSteps(): { hours: number[]; minutes: number[]; seconds: number[] | null } {
    const step = this.input?.getAttribute('step');
    const secs = stepHasSeconds(step) ? Number(step) : 0;
    const secStep = secs > 0 && secs < 60 && 60 % secs === 0 ? secs : 1;
    return {
      hours: hourOptions(hourStep(step)),
      minutes: minuteOptions(minuteStep(step)),
      seconds: secs ? minuteOptions(secStep) : null,
    };
  }

  /**
   * datetime-local: the picked day and time from the field's value (or the current wall time,
   * snapped to the step, when it is empty). Returns the picked day.
   */
  private readTime(input: HTMLInputElement): Date | null {
    const cur = parseLocalDateTime(input.value);
    const t = cur ?? localDateTimeOf(new Date(Date.now()));
    const { hours, minutes, seconds } = this.timeSteps();
    this.hour = cur ? t.hour : snapDown(t.hour, hours);
    this.minute = cur ? t.minute : snapDown(t.minute, minutes);
    this.second = cur ? t.second : seconds ? snapDown(t.second, seconds) : 0;
    this.pick = cur ? new Date(cur.year, cur.month - 1, cur.day) : null;
    return this.pick;
  }

  /** datetime-local: writes a wall time in the native format, inside min/max. */
  private writeTime(v: LocalDateTime, snap = false): void {
    const input = this.input;
    if (!input) return;
    const withSeconds = stepHasSeconds(input.getAttribute('step'));
    const { hours, minutes, seconds } = this.timeSteps();
    const t = snap
      ? {
          ...v,
          hour: snapDown(v.hour, hours),
          minute: snapDown(v.minute, minutes),
          second: seconds ? snapDown(v.second, seconds) : 0,
        }
      : v;
    this.write(clampLocalDateTime(formatLocalDateTime(t, withSeconds), input.min, input.max, withSeconds));
  }

  /** datetime-local: typing in the field while the picker is open keeps the picker in step. */
  private onTyped(e: Event): void {
    if (!this.pop || !this.withTime || !this.input || e.target !== this.input) return;
    const sel = this.readTime(this.input);
    if (sel) {
      this.focusDay = sel;
      this.view = new Date(sel.getFullYear(), sel.getMonth(), 1);
    }
    this.render(false);
  }

  private onPopChange(e: Event): void {
    const s = e.target as HTMLSelectElement;
    if (this.onTimeChange(s)) return;
    const { min, max } = this.bounds();
    if (s.dataset['s'] === 'm') this.view = new Date(this.view.getFullYear(), Number(s.value), 1);
    if (s.dataset['s'] === 'y') {
      let v = new Date(Number(s.value), this.view.getMonth(), 1);
      if (v > max) v = new Date(max.getFullYear(), max.getMonth(), 1);
      if (new Date(v.getFullYear(), v.getMonth() + 1, 0) < min)
        v = new Date(min.getFullYear(), min.getMonth(), 1);
      this.view = v;
    }
    this.focusDay = null;
    this.render(false);
    (this.pop?.querySelector(`[data-s="${s.dataset['s']}"]`) as HTMLElement | null)?.focus();
  }

  /** datetime-local: a change in the time row only updates the pending time (no re-render). */
  private onTimeChange(s: HTMLSelectElement): boolean {
    const k = s.dataset['s'];
    const n = Number(s.value);
    if (k === 'h') {
      const half = (this.pop?.querySelector('[data-s="ap"]') as HTMLSelectElement | null)?.value;
      this.hour = half === 'AM' || half === 'PM' ? from12Hour(n, half) : n;
    } else if (k === 'mi') {
      this.minute = n;
    } else if (k === 'sec') {
      this.second = n;
    } else if (k === 'ap') {
      this.hour = from12Hour(to12Hour(this.hour)[0], s.value === 'PM' ? 'PM' : 'AM');
    } else {
      return false;
    }
    return true;
  }

  /** datetime-local: the time row (hour, minute, optional second, AM/PM on a 12-hour clock). */
  private timeRow(): string {
    const { hours, minutes, seconds } = this.timeSteps();
    const twelve = uses12HourClock() && hours.length === 24;
    const opt = (v: number, label: string, on: boolean) =>
      `<option value="${v}"${on ? ' selected' : ''}>${label}</option>`;
    // A typed value off the step (e.g. 10:07 with a 15-minute step) keeps its own entry, selected.
    const list = (values: number[], cur: number, name: string, key: string) => {
      const all = values.includes(cur) ? values : [...values, cur].sort((a, b) => a - b);
      return `<select data-s="${key}" aria-label="${name}">${all.map((x) => opt(x, pad(x), x === cur)).join('')}</select>`;
    };
    const [h12, half] = to12Hour(this.hour);
    const hourSel = twelve
      ? `<select data-s="h" aria-label="Hour">${[12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
          .map((h) => opt(h, String(h), h === h12))
          .join('')}</select>`
      : list(hours, this.hour, 'Hour', 'h');
    const colon = '<span class="ds-dp-colon" aria-hidden="true">:</span>';
    const secSel = seconds ? colon + list(seconds, this.second, 'Second', 'sec') : '';
    const apSel = twelve
      ? `<select data-s="ap" aria-label="AM or PM">${(['AM', 'PM'] as const)
          .map((a) => `<option${a === half ? ' selected' : ''}>${a}</option>`)
          .join('')}</select>`
      : '';
    return `
      <div class="ds-dp-time" role="group" aria-label="Time">
        <span class="ds-dp-time-label" aria-hidden="true">Time</span>
        ${hourSel}${colon}${list(minutes, this.minute, 'Minute', 'mi')}${secSel}${apSel}
      </div>`;
  }

  private onGridKey(e: KeyboardEvent, day: HTMLButtonElement): void {
    const base = parseIso(day.dataset['d']);
    if (!base) return;
    const moves: Record<string, [number, number, number]> = {
      ArrowLeft: [-1, 0, 0],
      ArrowRight: [1, 0, 0],
      ArrowUp: [-7, 0, 0],
      ArrowDown: [7, 0, 0],
      PageUp: e.shiftKey ? [0, 0, -1] : [0, -1, 0],
      PageDown: e.shiftKey ? [0, 0, 1] : [0, 1, 0],
      Home: [-base.getDay(), 0, 0],
      End: [6 - base.getDay(), 0, 0],
    };
    const mv = moves[e.key];
    if (!mv) return;
    e.preventDefault();
    const { min, max } = this.bounds();
    let d = new Date(base.getFullYear() + mv[2], base.getMonth() + mv[1], base.getDate() + mv[0]);
    if (d < min) d = min;
    if (d > max) d = max;
    this.focusDay = d;
    this.view = new Date(d.getFullYear(), d.getMonth(), 1);
    this.render(true);
  }

  private render(focusGrid: boolean): void {
    const pop = this.pop;
    if (!pop || !this.input) return;
    const { min, max } = this.bounds();
    const todayIso = iso(today());
    const sel = this.withTime ? (this.pick ? iso(this.pick) : '') : this.input.value;
    const y = this.view.getFullYear();
    const m = this.view.getMonth();
    const first = new Date(y, m, 1);
    const start = new Date(y, m, 1 - first.getDay());
    const focusIso = this.focusDay ? iso(this.focusDay) : '';
    const years: number[] = [];
    for (let yy = max.getFullYear(); yy >= min.getFullYear(); yy--) years.push(yy);
    let cells = '';
    let hasFocus = false;
    for (let i = 0; i < 42; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      const k = iso(d);
      const inRange = d >= min && d <= max;
      const isFocus = k === focusIso && inRange;
      hasFocus ||= isFocus;
      const cls = [
        'ds-dp-day',
        d.getMonth() !== m ? 'out' : '',
        k === todayIso ? 'today' : '',
        k === sel ? 'sel' : '',
      ]
        .filter(Boolean)
        .join(' ');
      const name = `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}${k === todayIso ? ', today' : ''}`;
      cells += `<button type="button" class="${cls}" data-d="${k}" tabindex="${isFocus ? 0 : -1}" aria-label="${name}"${k === sel ? ' aria-pressed="true"' : ''}${inRange ? '' : ' disabled'}>${d.getDate()}</button>`;
    }
    const prevOk = new Date(y, m, 0) >= min;
    const nextOk = new Date(y, m + 1, 1) <= max;
    const todayOk = today() >= min && today() <= max;
    pop.innerHTML = `
      <div class="ds-dp-head">
        <button type="button" class="ds-dp-nav" data-nav="-1" aria-label="Previous month"${prevOk ? '' : ' disabled'}>&#8249;</button>
        <select data-s="m" aria-label="Month">${MONTHS.map((n, i) => `<option value="${i}"${i === m ? ' selected' : ''}>${n}</option>`).join('')}</select>
        <select data-s="y" aria-label="Year">${years.map((yy) => `<option${yy === y ? ' selected' : ''}>${yy}</option>`).join('')}</select>
        <button type="button" class="ds-dp-nav" data-nav="1" aria-label="Next month"${nextOk ? '' : ' disabled'}>&#8250;</button>
      </div>
      <div class="ds-dp-grid" role="grid">${DOW.map((x) => `<span class="ds-dp-dow" aria-hidden="true">${x}</span>`).join('')}${cells}</div>
      ${this.withTime ? this.timeRow() : ''}
      <div class="ds-dp-foot">
        <button type="button" class="ds-btn small" data-act="clear">Clear</button>
        ${
          this.withTime
            ? `<span class="ds-dp-foot-end">
          <button type="button" class="ds-btn small" data-act="now"${todayOk ? '' : ' disabled'}>Now</button>
          <button type="button" class="ds-btn small primary" data-act="set"${this.pick ? '' : ' disabled'}>Set</button>
        </span>`
            : `<button type="button" class="ds-btn small primary" data-act="today"${todayOk ? '' : ' disabled'}>Today</button>`
        }
      </div>`;
    if (!hasFocus) {
      // Keep one day reachable with Tab: the selected day, today, or the first day of the month in range.
      const fallback =
        (pop.querySelector('.ds-dp-day.sel:not([disabled])') as HTMLButtonElement | null) ??
        (pop.querySelector('.ds-dp-day.today:not([disabled])') as HTMLButtonElement | null) ??
        (pop.querySelector('.ds-dp-day:not(.out):not([disabled])') as HTMLButtonElement | null);
      fallback?.setAttribute('tabindex', '0');
    }
    if (focusGrid) (pop.querySelector('.ds-dp-day[tabindex="0"]') as HTMLElement | null)?.focus();
  }
}
