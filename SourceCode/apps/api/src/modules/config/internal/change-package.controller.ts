import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { z } from 'zod';
import { parseBody, parseIfMatch } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { PERMISSIONS, RequirePermission, satisfies } from '../../authz/authz.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import type { ChangePackageView } from '../config.api.js';
import { ChangePackageService } from './change-package.service.js';

const CreateBody = z.object({ title: z.string().trim().min(3).max(200) });
const VersionBody = z.object({
  type: z.enum([
    'workflow',
    'form',
    'rule',
    'code-table',
    'notification',
    'letter',
    'interface',
    'role',
    'case-type',
    'numbering',
  ]),
  key: z.string().regex(/^[a-z][a-z0-9.-]*$/),
  payload: z.record(z.unknown()),
});
const TransitionBody = z.object({ note: z.string().trim().max(2000).optional() });
const ACTIONS = ['submit', 'return', 'approve', 'promote'] as const;

/** Capabilities = permission keys held at `use` or higher; the workflow engine checks against them. */
function capabilitiesOf(principal: Principal): string[] {
  return [...(principal.permissions ?? new Map())]
    .filter(([, level]) => satisfies(level, 'use'))
    .map(([key]) => key);
}

/** Explicit business commands, not generic CRUD (engineering-standard §4, §6.8). */
@Controller('config/change-packages')
export class ChangePackageController {
  constructor(private readonly packages: ChangePackageService) {}

  @Get()
  @RequirePermission(PERMISSIONS.configPackageRead, 'read')
  list(@CurrentActor() actor: ActorContext, @CurrentPrincipal() p: Principal): Promise<ChangePackageView[]> {
    return this.packages.list(actor, capabilitiesOf(p));
  }

  @Get(':id')
  @RequirePermission(PERMISSIONS.configPackageRead, 'read')
  get(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: ActorContext,
    @CurrentPrincipal() p: Principal,
  ): Promise<ChangePackageView> {
    return this.packages.get(actor, id, capabilitiesOf(p));
  }

  @Post()
  @RequirePermission(PERMISSIONS.configPackageAuthor, 'use')
  create(@Body() body: unknown, @CurrentActor() actor: ActorContext, @CurrentPrincipal() p: Principal) {
    return this.packages.create(actor, parseBody(CreateBody, body).title, capabilitiesOf(p));
  }

  @Post(':id/versions')
  @RequirePermission(PERMISSIONS.configPackageAuthor, 'use')
  addVersion(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentActor() actor: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.packages.addVersion(actor, id, parseBody(VersionBody, body), capabilitiesOf(p));
  }

  /** POST /config/change-packages/{id}/transitions/{action}, validated by the workflow engine (§4). */
  @Post(':id/transitions/:action')
  @RequirePermission(PERMISSIONS.configPackageRead, 'use')
  transition(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('action') action: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() body: unknown,
    @CurrentActor() actor: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const act = parseBody(z.enum(ACTIONS), action);
    const { note } = parseBody(TransitionBody, body ?? {});
    return this.packages.transition(actor, id, act, parseIfMatch(ifMatch), note, capabilitiesOf(p));
  }
}
