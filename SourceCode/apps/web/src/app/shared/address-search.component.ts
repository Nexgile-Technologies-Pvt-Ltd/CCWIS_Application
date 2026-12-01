import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  model,
  output,
  signal,
} from '@angular/core';
import { IconComponent } from '@ccwis/design/angular';
import { CodeLabels } from './labels';
import { addressLine, AddressLookup, type AddressSuggestion, fillAddress } from './address-lookup';

type Option = { key: string; label: string };
const SAME = { line1: 'line1', city: 'city', state: 'state', county: 'county', postalCode: 'postalCode' };

let next = 0;

/**
 * Address search (client request 2026-11): type part of an address, choose one of the suggestions,
 * and the form fills its address fields from it (`picked`). The fields stay as they were and can be
 * edited; nothing is filled until a suggestion is chosen. Hidden when the lookup is switched off.
 *
 * A combobox with a list of options (WAI-ARIA APG): Up and Down move through the suggestions, Enter
 * chooses one, Escape closes the list. Enter never submits the surrounding form from here.
 */
@Component({
  selector: 'ccwis-address-search',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (lookup.enabled()) {
      <div class="ds-field address-search">
        <label [for]="id">{{ label() }}</label>
        <p class="ds-hint" [id]="id + '-hint'">
          Type the house number and street name, then choose an address to fill in
          {{ single() ? 'the address box' : 'the address fields' }}. You can still change
          {{ single() ? 'it' : 'them' }}. The search does not verify addresses.
        </p>
        <div class="box">
          <ds-icon name="location_on" [size]="18" aria-hidden="true" />
          <input
            [id]="id"
            type="search"
            role="combobox"
            autocomplete="off"
            aria-autocomplete="list"
            [attr.aria-expanded]="open()"
            [attr.aria-controls]="id + '-list'"
            [attr.aria-activedescendant]="active() >= 0 ? id + '-opt-' + active() : null"
            [attr.aria-describedby]="id + '-hint'"
            [attr.aria-busy]="searching() || null"
            [value]="text()"
            (input)="typed($any($event.target).value)"
            (keydown)="key($event)"
            (blur)="closeSoon()"
          />
        </div>
        <ul
          class="list"
          role="listbox"
          [id]="id + '-list'"
          aria-label="Suggested addresses"
          [hidden]="!open()"
        >
          @for (s of suggestions(); track $index) {
            <li
              role="option"
              [id]="id + '-opt-' + $index"
              [class.active]="$index === active()"
              [attr.aria-selected]="$index === active()"
              (mousedown)="$event.preventDefault()"
              (click)="pick(s)"
            >
              {{ s.label }}
            </li>
          }
          <!-- Where the suggestions come from (the free plan's credit); not an option. -->
          <li role="presentation" class="credit">Address suggestions by Geoapify</li>
        </ul>
        <p class="status ds-muted" role="status">
          @if (searching()) {
            <span class="spinner" aria-hidden="true"></span>
          }
          {{ status() }}
        </p>
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .address-search {
      position: relative;
    }
    .box {
      position: relative;
    }
    .box ds-icon {
      position: absolute;
      left: 0.6rem;
      top: 50%;
      transform: translateY(-50%);
      color: var(--muted);
      pointer-events: none;
    }
    .box input {
      width: 100%;
      padding-left: 2.1rem;
    }
    .list {
      position: absolute;
      z-index: 20;
      left: 0;
      right: 0;
      margin: 0.15rem 0 0;
      padding: 0.25rem 0;
      list-style: none;
      background: var(--surface, var(--bg));
      border: 1px solid var(--border);
      border-radius: var(--radius);
      box-shadow: var(--elev-2);
      max-height: 16rem;
      overflow-y: auto;
    }
    .list li {
      padding: 0.45rem 0.75rem;
      cursor: pointer;
    }
    .list li:hover {
      background: color-mix(in srgb, var(--primary) 12%, var(--bg));
    }
    /* The arrow-key option is the only focus indicator here (aria-activedescendant): make it plain. */
    .list li.active {
      background: var(--primary-subtle);
      box-shadow: inset 3px 0 0 var(--primary);
      outline: 2px solid var(--focus);
      outline-offset: -2px;
    }
    .list li.credit {
      padding: 0.3rem 0.75rem 0.1rem;
      font-size: var(--text-xs, 0.75rem);
      color: var(--muted);
      cursor: default;
      border-top: 1px solid var(--border);
    }
    .list li.credit:hover {
      background: none;
    }
    .spinner {
      display: inline-block;
      width: 0.8em;
      height: 0.8em;
      margin-right: 0.35em;
      vertical-align: -0.1em;
      border: 2px solid var(--border);
      border-top-color: var(--primary);
      border-radius: 50%;
      animation: addr-spin 0.8s linear infinite;
    }
    @keyframes addr-spin {
      to {
        transform: rotate(360deg);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .spinner {
        animation: none;
      }
    }
    .status {
      margin: 0.2rem 0 0;
      font-size: var(--text-sm);
      min-height: 1em;
    }
    .status:empty {
      display: none;
    }
  `,
})
export class AddressSearchComponent {
  protected readonly lookup = inject(AddressLookup);
  private readonly codes = inject(CodeLabels);
  readonly label = input('Search for an address');
  /** The chosen suggestion: the form copies its parts into its address fields. */
  readonly picked = output<AddressSuggestion>();
  /**
   * Fills a form object in place: `fields` maps line1, city, state, county and postalCode to the
   * object's properties (by default the same names). State is matched to the U.S. state list (its
   * keys are the two-letter codes) and County to `countyOptions` when given (options or names).
   */
  readonly fill = input<object | null | undefined>(undefined);
  readonly fields =
    input<Partial<Record<'line1' | 'city' | 'state' | 'county' | 'postalCode', string>>>(SAME);
  readonly countyOptions = input<readonly (Option | string)[] | undefined>(undefined);
  /** For a single address box: bound with [(line)], it receives the chosen address on one line. */
  readonly line = model<string | null | undefined>(undefined);

  protected readonly id = `addr-search-${++next}`;
  protected readonly text = signal('');
  protected readonly suggestions = signal<readonly AddressSuggestion[]>([]);
  protected readonly open = signal(false);
  protected readonly active = signal(-1);
  protected readonly status = signal('');
  /** A search is on its way (the first call can be slow): shown, and the old list is closed. */
  protected readonly searching = signal(false);
  /** One address box ([(line)]) rather than separate fields ([fill]). */
  protected readonly single = computed(() => this.fill() === undefined);
  private timer: ReturnType<typeof setTimeout> | undefined;
  private asked = 0;

  constructor() {
    void this.lookup.check();
    void this.codes.load('us-state');
  }

  protected typed(value: string): void {
    this.text.set(value);
    clearTimeout(this.timer);
    if (value.trim().length < 3) {
      this.close();
      this.searching.set(false);
      this.status.set('');
      return;
    }
    // The list shown is for the old text: close it so Enter cannot choose a stale suggestion.
    this.close();
    this.searching.set(true);
    this.status.set('Searching…');
    this.timer = setTimeout(() => void this.ask(value.trim()), 300);
  }

  private async ask(text: string): Promise<void> {
    const ticket = ++this.asked;
    const r = await this.lookup.suggest(text);
    if (ticket !== this.asked) return; // a later search answered or is on its way
    this.searching.set(false);
    this.suggestions.set(r.suggestions);
    this.active.set(-1);
    this.open.set(r.suggestions.length > 0);
    this.status.set(
      r.unavailable
        ? 'Address search is not available right now. Type the address in the fields.'
        : r.suggestions.length
          ? `${r.suggestions.length} addresses found. Use the arrow keys to choose one.`
          : 'No match yet. Keep typing the street name, or type the address yourself.',
    );
  }

  protected key(e: KeyboardEvent): void {
    const count = this.suggestions().length;
    if (e.key === 'ArrowDown' && count) {
      e.preventDefault();
      this.open.set(true);
      this.active.set((this.active() + 1) % count);
    } else if (e.key === 'ArrowUp' && count) {
      e.preventDefault();
      this.open.set(true);
      this.active.set(this.active() <= 0 ? count - 1 : this.active() - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const s = this.suggestions()[this.active()];
      if (this.open() && s) this.pick(s);
    } else if (e.key === 'Escape' && this.open()) {
      e.preventDefault();
      this.close();
    }
  }

  protected pick(s: AddressSuggestion): void {
    const target = this.fill();
    if (target) {
      const county = this.countyOptions()?.map((o) => (typeof o === 'string' ? { key: o, label: o } : o));
      fillAddress(target as Record<string, unknown>, s, this.fields(), {
        state: this.codes.options('us-state'),
        ...(county ? { county } : {}),
      });
    }
    this.picked.emit(s);
    // Unbound, this only changes the component's own copy; bound with [(line)], the form's box.
    this.line.set(addressLine(s));
    this.text.set('');
    this.suggestions.set([]);
    this.close();
    this.status.set(`Address filled in from the search (not verified): ${s.label}. Check the address.`);
  }

  protected closeSoon(): void {
    setTimeout(() => this.close(), 150);
  }

  private close(): void {
    this.open.set(false);
    this.active.set(-1);
  }
}
