import { Body, Controller, Get, Headers, Inject, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { z } from 'zod';
import { parseBody, parseIfMatch } from '../../../common/zod-body.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { DEFINITION_READER, type DefinitionReader } from '../workflow.api.js';
import { capabilitiesOf, RequirePermission, satisfies } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { ApprovalService } from './approval.service.js';
import { WorkQueueService } from './work-queue.service.js';
import { resolveForm } from './assessment-results.js';
import { usefulLinks } from './useful-links.js';

const DecideBody = z.object({
  decision: z.enum(['approve', 'return']),
  note: z.string().trim().max(2000).optional(),
});

const MINOR_WORDS = new Set(['of', 'the', 'and', 'for', 'de', '&']);

/** Increment 145: an agency's short name from its name, e.g. "Child Welfare" → "CW". */
export const initials = (name: string): string =>
  name
    .split(/\s+/)
    .filter((w) => w && !MINOR_WORDS.has(w.toLowerCase()))
    .map((w) => w[0]!.toUpperCase())
    .join('')
    .slice(0, 8);

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/**
 * Increment 157: the configured HELP menu entries. Only https links and paths inside the
 * application are kept, so configuration cannot put a script or another scheme in the menu.
 */
export const helpLinks = (outputs: readonly Record<string, unknown>[]): { label: string; url: string }[] =>
  outputs
    .map((o) => ({ label: text(o['label']), url: text(o['url']) }))
    .filter((l) => l.label && (/^https:\/\/[^\s]+$/i.test(l.url) || /^\/app\/[\w\-/]*$/.test(l.url)));

/** Work queues and the approval inbox (prototype redesign: workspace and team view). */
@Controller('work')
export class WorkController {
  constructor(
    private readonly queue: WorkQueueService,
    private readonly approvals: ApprovalService,
    private readonly uow: UnitOfWork,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
  ) {}

  /** The effective form definition, so the browser renders and validates exactly what the server will. */
  @Get('forms/:key')
  @RequirePermission('workflow.queue.read', 'read')
  form(@Param('key') key: string, @CurrentActor() actor: ActorContext) {
    const formKey = parseBody(z.string().regex(/^[a-z][a-z0-9.-]*$/), key);
    return this.uow.run(actor, async (tx) => {
      const { definition, version } = await this.defs.form(tx, formKey);
      // Increment 146/147: a decision field and a scored form carry their effective tables, so the
      // form shows the decision and the scores live with the same rules the server applies on submit.
      return { definition: await resolveForm(tx, this.defs, definition), version };
    });
  }

  /** Increment 116: screen layout settings the web applies (ui.layout), e.g. the section menu orientation. */
  @Get('ui-settings')
  @RequirePermission('platform.session.read', 'read')
  uiSettings(@CurrentActor() actor: ActorContext, @CurrentPrincipal() p: Principal) {
    return this.uow.run(actor, async (tx) => {
      const setting = async (key: string) =>
        (await this.defs.decide(tx, 'ui.layout', { setting: key })).outputs[0]?.['value'];
      const minutes = (v: unknown, fallback: number) => (typeof v === 'number' && v > 0 ? v : fallback);
      const shortName = await setting('agency-short-name');
      return {
        sectionMenu: (await setting('section-menu')) === 'horizontal' ? 'horizontal' : 'vertical',
        // Increment 126: the idle sign-out and its warning.
        idleMinutes: minutes(await setting('idle-minutes'), 30),
        idleWarningMinutes: minutes(await setting('idle-warning-minutes'), 2),
        // Increment 145 (CJAMS Supervisor List "AGENCY", e.g. CW): configured, or the name's initials.
        agencyShortName:
          typeof shortName === 'string' && shortName.trim() ? shortName.trim() : initials(p.agencyName),
        // Increment 157 (CJAMS header "Contact Support" and HELP): the agency's help desk and help pages.
        support: {
          email: text(await setting('support-email')),
          phone: text(await setting('support-phone')),
          hours: text(await setting('support-hours')),
        },
        // A tenant on an older release has no ui.help-links table yet: no entries rather than an error.
        helpLinks: helpLinks(
          (await this.defs.decide(tx, 'ui.help-links', { menu: 'help' }).catch(() => ({ outputs: [] })))
            .outputs,
        ),
        // Increment 224 (intake redesign): the rails' Useful links; none until the agency adds them.
        usefulLinks: usefulLinks(
          (
            await this.defs
              .decide(tx, 'ui.useful-links', { card: 'useful-links' })
              .catch(() => ({ outputs: [] }))
          ).outputs,
        ),
        // Mockups 2026-11-06: the work queue's priority pill thresholds (`ui.task-priority`). A
        // tenant provisioned before the table exists gets the product defaults.
        taskPriority: await this.taskPriority(tx),
        // Missouri RFP (2026-11-10): the agency's default colour theme (ui.layout default-theme);
        // empty = the product default. A user's own pick in the browser still wins.
        defaultTheme: text(await setting('default-theme')),
      };
    });
  }

  private async taskPriority(tx: Parameters<DefinitionReader['decide']>[0]) {
    const days = async (setting: string, fallback: number) => {
      const v = (await this.defs.decide(tx, 'ui.task-priority', { setting }).catch(() => ({ outputs: [] })))
        .outputs[0]?.['value'];
      return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
    };
    return {
      highBelowDays: await days('high-below-days', 0),
      mediumWithinDays: await days('medium-within-days', 14),
    };
  }

  @Get('queue')
  @RequirePermission('workflow.queue.read', 'read')
  myQueue(@CurrentActor() actor: ActorContext, @CurrentPrincipal() p: Principal) {
    return this.queue.forUser(actor, satisfies(p.permissions?.get('workflow.approval.decide'), 'use'));
  }

  @Get('approvals')
  @RequirePermission('workflow.approval.decide', 'use')
  pending(@CurrentActor() actor: ActorContext, @CurrentPrincipal() p: Principal) {
    // Every granted key, at any level: the item link depends on what the user can open.
    return this.approvals.pending(actor, [...(p.permissions?.keys() ?? [])]);
  }

  /** Increment 94 (CJAMS "All approval records"): decided approvals of the last 90 days. */
  @Get('approvals/history')
  @RequirePermission('workflow.approval.decide', 'use')
  history(@CurrentActor() actor: ActorContext, @CurrentPrincipal() p: Principal) {
    return this.approvals.history(actor, [...(p.permissions?.keys() ?? [])]);
  }

  @Post('approvals/:id/decide')
  @RequirePermission('workflow.approval.decide', 'use')
  decide(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() body: unknown,
    @CurrentActor() actor: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const { decision, note } = parseBody(DecideBody, body);
    return this.approvals.decide(
      actor,
      id,
      decision,
      note,
      parseIfMatch(ifMatch),
      capabilitiesOf(p.permissions),
    );
  }
}
