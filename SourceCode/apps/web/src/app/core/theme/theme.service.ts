import { DOCUMENT } from '@angular/common';
import { Injectable, inject, signal } from '@angular/core';
import { THEMES, type Theme } from '@ccwis/design';
import { resolveTheme } from './theme';

const STORAGE_KEY = 'ccwis.theme';
const TEXT_SIZE_KEY = 'ccwis.textSize';

/** UI refresh 2026-11: the text size choices (the root font size; every rem-based size follows). */
export interface TextSize {
  readonly id: 'small' | 'medium' | 'large';
  readonly label: string;
  readonly px: number;
}
export const TEXT_SIZES: readonly TextSize[] = [
  { id: 'small', label: 'Small', px: 14 },
  { id: 'medium', label: 'Medium', px: 15 },
  { id: 'large', label: 'Large', px: 16 },
];
/**
 * The default stays 16px: every rem-sized touch target (1.5rem = 24px) then meets WCAG 2.2 2.5.8;
 * Small (15px) is a user choice for denser screens.
 */
const DEFAULT_TEXT_SIZE: TextSize = { id: 'large', label: 'Large', px: 16 };

/**
 * Applies a theme by setting `data-theme` on <html> (§5a): the user's own pick in this browser, else
 * the agency's default (`ui.layout` default-theme, e.g. missouri), else the product default.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly document = inject(DOCUMENT);
  readonly themes: readonly Theme[] = THEMES;
  readonly current = signal<Theme>(resolveTheme(this.read()));
  readonly textSizes = TEXT_SIZES;
  readonly textSize = signal<TextSize>(
    TEXT_SIZES.find((s) => s.id === this.readKey(TEXT_SIZE_KEY)) ?? DEFAULT_TEXT_SIZE,
  );

  constructor() {
    this.apply(this.current());
    this.applyTextSize(this.textSize());
  }

  /** Sets the text size for this browser (remembered like the theme). */
  selectTextSize(id: string): void {
    const size = TEXT_SIZES.find((s) => s.id === id) ?? DEFAULT_TEXT_SIZE;
    this.textSize.set(size);
    this.applyTextSize(size);
    try {
      this.document.defaultView?.localStorage.setItem(TEXT_SIZE_KEY, size.id);
    } catch {
      // why: storage can be unavailable (private mode); the size still applies for this session.
    }
  }

  private applyTextSize(size: TextSize): void {
    const root = this.document.documentElement;
    root.style.fontSize = `${size.px}px`;
    root.setAttribute('data-text-size', size.id);
  }

  private readKey(key: string): string | null {
    try {
      return this.document.defaultView?.localStorage.getItem(key) ?? null;
    } catch {
      return null;
    }
  }

  /**
   * Missouri RFP (2026-11-10): the agency's default theme from configuration. It applies only while
   * the user has not picked a theme in this browser, and is not remembered as their pick; an id the
   * product does not ship is ignored.
   */
  useAgencyDefault(id: string | null | undefined): void {
    if (!id || this.read() !== null || !THEMES.some((t) => t.id === id)) return;
    const theme = resolveTheme(id);
    this.current.set(theme);
    this.apply(theme);
  }

  select(id: string): void {
    const theme = resolveTheme(id);
    this.current.set(theme);
    this.apply(theme);
    try {
      this.document.defaultView?.localStorage.setItem(STORAGE_KEY, theme.id);
    } catch {
      // why: storage can be unavailable (private mode); the theme still applies for this session.
    }
  }

  private apply(theme: Theme): void {
    this.document.documentElement.setAttribute('data-theme', theme.id);
  }

  private read(): string | null {
    try {
      return this.document.defaultView?.localStorage.getItem(STORAGE_KEY) ?? null;
    } catch {
      return null;
    }
  }
}
