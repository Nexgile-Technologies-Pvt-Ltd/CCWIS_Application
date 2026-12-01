import { HttpClient } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { type IconName, isIconName } from '@ccwis/design/menu';
import { environment } from '../../environments/environment';
import { ThemeService } from './theme/theme.service';

export type SectionMenu = 'vertical' | 'horizontal';
export interface SupportContact {
  readonly email: string;
  readonly phone: string;
  readonly hours: string;
}
export interface HelpLink {
  readonly label: string;
  /** https, or a path in the application (/app/...). */
  readonly url: string;
}

/** Increment 224: one of the agency's Useful Links (configuration ui.useful-links). */
export interface UsefulLink {
  readonly label: string;
  /** https, or a path in the application (/app/...). */
  readonly url: string;
  readonly icon: IconName;
}

/** Mockups 2026-11-06: the days until the due date that make a queue row High or Medium priority. */
export interface TaskPriority {
  /** Fewer days than this is High (0: overdue). */
  readonly highBelowDays: number;
  /** Up to this many days is Medium; later is Low. */
  readonly mediumWithinDays: number;
}
/** The product defaults of `ui.task-priority` (packages/model switches.ts). */
export const DEFAULT_TASK_PRIORITY: TaskPriority = { highBelowDays: 0, mediumWithinDays: 14 };

/**
 * Screen layout settings from configuration (increment 116; `ui.layout`): how record pages show
 * their sections. Loaded once; until then, and if the call fails, the default (a vertical menu on
 * the left) applies.
 */
@Injectable({ providedIn: 'root' })
export class UiSettings {
  private readonly http = inject(HttpClient);
  private readonly theme = inject(ThemeService);
  private loading: Promise<void> | null = null;
  readonly sectionMenu = signal<SectionMenu>('vertical');
  /** Increment 126: minutes without activity before sign-out, and the warning before it. */
  readonly idleMinutes = signal(30);
  readonly idleWarningMinutes = signal(2);
  /** Increment 145 (CJAMS Supervisor List "AGENCY"): the agency's short name, e.g. CW. */
  readonly agencyShortName = signal('');
  /** Increment 157 (CJAMS header "Contact Support" and HELP): the agency's help desk and help pages. */
  readonly support = signal<SupportContact>({ email: '', phone: '', hours: '' });
  readonly helpLinks = signal<readonly HelpLink[]>([]);
  /** Increment 224: the agency's Useful Links for the right rails; none by default (the card hides). */
  readonly usefulLinks = signal<readonly UsefulLink[]>([]);
  /**
   * Mockups 2026-11-06: the work queue's priority pill thresholds (`ui.task-priority`), in days
   * until the due date. The product defaults apply until the settings load, and if they fail.
   */
  readonly taskPriority = signal<TaskPriority>(DEFAULT_TASK_PRIORITY);

  load(): Promise<void> {
    this.loading ??= firstValueFrom(
      this.http.get<{
        sectionMenu: SectionMenu;
        idleMinutes?: number;
        idleWarningMinutes?: number;
        agencyShortName?: string;
        support?: SupportContact;
        helpLinks?: HelpLink[];
        usefulLinks?: { label: string; url: string; icon?: string }[];
        taskPriority?: TaskPriority;
        defaultTheme?: string;
      }>(`${environment.apiBase}/work/ui-settings`),
    ).then(
      (s) => {
        this.sectionMenu.set(s.sectionMenu === 'horizontal' ? 'horizontal' : 'vertical');
        this.agencyShortName.set(s.agencyShortName ?? '');
        if (s.support) this.support.set(s.support);
        this.helpLinks.set(s.helpLinks ?? []);
        this.usefulLinks.set(
          (s.usefulLinks ?? []).map((l) => ({
            label: l.label,
            url: l.url,
            icon: isIconName(l.icon) ? l.icon : 'link',
          })),
        );
        if (s.taskPriority) this.taskPriority.set(s.taskPriority);
        // Missouri RFP: the agency's default theme, unless the user has picked one.
        this.theme.useAgencyDefault(s.defaultTheme);
        if (s.idleMinutes && s.idleMinutes > 0) this.idleMinutes.set(s.idleMinutes);
        if (s.idleWarningMinutes && s.idleWarningMinutes > 0)
          this.idleWarningMinutes.set(s.idleWarningMinutes);
      },
      () => undefined,
    );
    return this.loading;
  }
}
