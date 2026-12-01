import { HttpClient } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';

/** One suggested address, split into the parts the address forms hold (platform/address-lookup). */
export interface AddressSuggestion {
  /** The whole address on one line, as the list shows it. */
  readonly label: string;
  /** House number and street ("123 Main St"); '' when the suggestion has none. */
  readonly line1: string;
  readonly city: string;
  /** County name without the word "County". */
  readonly county: string;
  /** Two-letter state code. */
  readonly state: string;
  readonly postalCode: string;
}

interface LookupView {
  readonly enabled: boolean;
  readonly suggestions: readonly AddressSuggestion[];
  readonly unavailable?: boolean;
}

/**
 * Address lookup (client request 2026-11). The API holds the provider key and asks the provider;
 * when no key is configured the lookup is off and the address search boxes do not show.
 */
@Injectable({ providedIn: 'root' })
export class AddressLookup {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiBase}/platform/address-lookup`;
  private checked: Promise<void> | null = null;
  /** The lookup is switched on (a provider key is configured). */
  readonly enabled = signal(false);

  /** Asks once per session whether the lookup is on. */
  check(): Promise<void> {
    this.checked ??= firstValueFrom(this.http.get<LookupView>(this.url)).then(
      (v) => this.enabled.set(Boolean(v?.enabled)),
      () => this.enabled.set(false),
    );
    return this.checked;
  }

  async suggest(text: string): Promise<LookupView> {
    try {
      return await firstValueFrom(this.http.get<LookupView>(this.url, { params: { text } }));
    } catch {
      return { enabled: true, suggestions: [], unavailable: true };
    }
  }
}

/** The address parts a form keeps, each mapped to the property of the form's object that holds it. */
export type AddressTarget<T> = Partial<Record<Exclude<keyof AddressSuggestion, 'label'>, keyof T>>;

/**
 * Writes a chosen suggestion into a form's object: each mapped part that the suggestion has replaces
 * the field's value; a part it lacks leaves the field as it was (the worker can still edit them all).
 * `options` turns a State or County name into the key of the form's list ("Cole" → "cole").
 */
export function fillAddress<T extends object>(
  target: T,
  s: AddressSuggestion,
  keys: AddressTarget<T>,
  options: Partial<Record<'state' | 'county', readonly { key: string; label: string }[]>> = {},
): void {
  for (const part of Object.keys(keys) as (keyof AddressTarget<T>)[]) {
    const field = keys[part];
    const raw = s[part];
    if (!field || !raw) continue;
    const list = part === 'state' || part === 'county' ? options[part] : undefined;
    // A list not loaded (empty) cannot be matched: the value is kept as given (state keys are the codes).
    const value = list?.length ? optionKey(list, raw) : raw;
    if (value) (target as Record<keyof T, unknown>)[field] = value;
  }
}

/** The key of the list option whose key or label is `value` (ignoring case, "County", "Saint"/"St."). */
export function optionKey(options: readonly { key: string; label: string }[], value: string): string {
  const norm = (v: string) =>
    v
      .toLowerCase()
      .replace(/\bcounty\b/g, '')
      .replace(/\bsaint\b/g, 'st')
      .replace(/[^a-z0-9]/g, '');
  const want = norm(value);
  return options.find((o) => norm(o.key) === want || norm(o.label) === want)?.key ?? '';
}

/** A suggestion as one line for a single address box ("123 Main St, Jefferson City, MO 65101"). */
export function addressLine(s: AddressSuggestion): string {
  const tail = [s.state, s.postalCode].filter(Boolean).join(' ');
  return [s.line1, s.city, tail].filter(Boolean).join(', ') || s.label;
}
