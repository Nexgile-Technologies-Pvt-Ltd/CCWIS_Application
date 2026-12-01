import { Directive, ElementRef, HostListener, inject, signal, viewChild } from '@angular/core';

/**
 * Increment 157: the behaviour every header drop-down shares (Contact Support, Help, notifications,
 * the module switcher), as the user menu (increment 112): the button toggles the panel, Escape
 * closes it and returns focus to the button, a click outside closes it.
 */
@Directive()
export abstract class Disclosure {
  private readonly host = inject(ElementRef<HTMLElement>);
  protected readonly open = signal(false);
  private readonly toggleButton = viewChild<ElementRef<HTMLButtonElement>>('toggle');

  protected flip(): void {
    this.open.set(!this.open());
    if (this.open()) this.opened();
  }

  /** Called each time the panel opens (e.g. to refresh what it shows). */
  protected opened(): void {
    /* nothing by default */
  }

  protected close(): void {
    this.open.set(false);
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    if (!this.open()) return;
    this.open.set(false);
    this.toggleButton()?.nativeElement.focus();
  }

  @HostListener('document:click', ['$event'])
  protected onDocumentClick(e: MouseEvent): void {
    if (this.open() && !this.host.nativeElement.contains(e.target as Node)) this.open.set(false);
  }
}

/** The panel styles the header drop-downs share (tokens only). */
export const PANEL_STYLES = `
  :host {
    position: relative;
    display: inline-block;
  }
  .toggle {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    font: inherit;
    font-weight: 600;
    color: inherit;
    background: none;
    border: 1px solid transparent;
    border-radius: var(--radius-md);
    min-height: 2.5rem;
    padding: 0.3rem 0.5rem;
    cursor: pointer;
  }
  /* Increment 195: a quiet tint on hover and while open; the open panel keeps a frame. */
  .toggle:hover {
    background: color-mix(in srgb, currentColor 10%, transparent);
  }
  .toggle[aria-expanded='true'] {
    background: color-mix(in srgb, currentColor 10%, transparent);
    border-color: currentColor;
  }
  .panel {
    position: absolute;
    right: 0;
    top: calc(100% + 0.4rem);
    z-index: 50;
    min-width: 18rem;
    max-width: min(26rem, calc(100vw - 2rem));
    background: var(--bg);
    color: var(--text);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    box-shadow: var(--elev-3);
    padding: 0.75rem 1rem;
    font-weight: 400;
  }
  .panel h2 {
    font-size: 1rem;
    margin: 0 0 0.5rem;
  }
  .panel ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  /* Increment 195: the words fold into the icon below 100rem, so the header stays one bar (with the
     search box, "Contact Support" wrapped at 1440px). Mockups 2026-11-06: the words show from 80rem
     ("Contact Support" and "Help" as text menu buttons); the search box gives up the width. */
  .toggle .label {
    white-space: nowrap;
  }
  @media (max-width: 79.99rem) {
    .toggle .label {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
    }
  }
  /* Increment 195: on a phone the header tools are icons only, so they fit beside the logo. */
  @media (max-width: 40rem) {
    .toggle {
      padding: 0.3rem 0.2rem;
      min-width: 2.25rem;
      justify-content: center;
    }
    .toggle .chevron {
      display: none;
    }
  }
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
`;
