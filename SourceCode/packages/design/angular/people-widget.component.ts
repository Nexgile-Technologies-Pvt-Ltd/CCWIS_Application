import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, contentChild, input, TemplateRef } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AvatarComponent } from './avatar.component';
import { SectionCardComponent } from './section-card.component';

/** A person on a record, with the roles the record gives them. */
export interface WidgetPerson {
  readonly id: string;
  readonly name: string;
  /** Route to the person's profile; omitted when the user may not open it. */
  readonly link?: string | readonly unknown[];
  /** Roles on this record, e.g. "Alleged victim", "Assigned worker". */
  readonly roles: readonly string[];
  /** One short line, e.g. "10 yrs". */
  readonly detail?: string;
  /** A short status word shown on the right, e.g. "Confirmed". */
  readonly status?: string;
}

/**
 * People widget (increment 192): the people on a record with their roles, for the record's left
 * rail. An optional `<ng-template let-person>` child adds a per-person action (for example
 * "Confirm"); `[actions]` content sits in the card header (for example "Manage").
 */
@Component({
  selector: 'ds-people-widget',
  imports: [NgTemplateOutlet, RouterLink, AvatarComponent, SectionCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ds-section-card [heading]="heading()" [count]="people().length" [level]="level()" dense>
      <ng-container ngProjectAs="[actions]"><ng-content select="[actions]" /></ng-container>
      <ul class="people">
        @for (p of people(); track p.id) {
          <li>
            <ds-avatar [name]="p.name" />
            <span class="who">
              @if (p.link) {
                <a [routerLink]="p.link">{{ p.name }}</a>
              } @else {
                <strong>{{ p.name }}</strong>
              }
              <span class="roles">{{ [p.detail, p.roles.join(', ')].filter(nonEmpty).join(' · ') }}</span>
            </span>
            @if (row(); as t) {
              <ng-container *ngTemplateOutlet="t; context: { $implicit: p }" />
            } @else if (p.status) {
              <span class="status">{{ p.status }}</span>
            }
          </li>
        } @empty {
          <li class="empty">{{ empty() }}</li>
        }
      </ul>
    </ds-section-card>
  `,
  styles: `
    .people {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    li {
      display: flex;
      gap: var(--space-3);
      align-items: center;
      padding: var(--space-2) 0;
      border-bottom: 1px solid var(--line-soft);
    }
    li:last-child {
      border-bottom: 0;
    }
    .who {
      display: flex;
      flex-direction: column;
      gap: 0.125rem;
      flex: 1;
      min-width: 0;
      font-size: var(--text-sm);
      line-height: var(--leading-tight);
    }
    .who a,
    .who strong {
      font-weight: 700;
      overflow-wrap: anywhere;
    }
    .roles,
    .status,
    .empty {
      color: var(--muted);
      font-size: var(--text-xs);
    }
    /* Phase 2: the status word as a quiet outlined pill (the word carries the meaning). */
    .status {
      flex: none;
      padding: 0.0625rem var(--space-2);
      border: 1px solid var(--line);
      border-radius: var(--radius-pill);
      background: var(--surface-raised);
      font-weight: 600;
      white-space: nowrap;
    }
    :host-context([data-density='compact']) li {
      padding: var(--space-1) 0;
    }
  `,
})
export class PeopleWidgetComponent {
  readonly heading = input<string>('People');
  readonly level = input<2 | 3>(2);
  readonly people = input.required<readonly WidgetPerson[]>();
  readonly empty = input<string>('No people recorded yet.');
  protected readonly row = contentChild<TemplateRef<{ $implicit: WidgetPerson }>>(TemplateRef);
  protected readonly nonEmpty = (s: string | undefined): boolean => !!s;
}
