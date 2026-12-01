import { ValidationError } from '@ccwis/contracts';
import { agency } from '@ccwis/db';
import { Body, Controller, Injectable, Put } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { PERMISSIONS, RequirePermission } from '../../authz/authz.api.js';
import { CurrentActor } from '../platform.api.js';

/** What the header shows at the top left after sign-in (increment 262). */
export interface BrandingView {
  /** The agency's logo as a data URL, or null: the header then shows the agency name. */
  readonly logo: string | null;
  /** The logo's alt text; the agency name when none was set. */
  readonly logoAlt: string;
}

/** At most 64 KB of image, as base64 (4 characters per 3 bytes) after its data: prefix. */
export const MAX_LOGO_BYTES = 64 * 1024;
const LOGO = /^data:image\/(png|jpeg|webp|svg\+xml);base64,([A-Za-z0-9+/]+={0,2})$/;

export async function brandingOf(tx: Tx): Promise<BrandingView> {
  const [row] = await tx.db
    .select({ name: agency.name, logo: agency.logoDataUrl, alt: agency.logoAlt })
    .from(agency)
    .where(eq(agency.id, tx.actor.agencyId));
  return { logo: row?.logo ?? null, logoAlt: row?.alt ?? row?.name ?? '' };
}

const brandingSchema = z.object({
  /** A data URL, or null to remove the logo (the header then shows the agency name). */
  logo: z.string().max(90_000).nullable(),
  logoAlt: z.string().trim().min(1).max(120).nullable().default(null),
});

/**
 * Increment 262: the tenant branding setting. The agency's administrator uploads the agency's logo
 * (PNG, JPEG, WebP or SVG, at most 64 KB) and its alt text; the logo is data of the tenant, never
 * part of the product code. Each change is audited; the logo itself is not copied into the audit
 * record (only its type and size), so the audit trail stays small.
 */
@Injectable()
export class BrandingService {
  constructor(private readonly uow: UnitOfWork) {}

  replace(actor: ActorContext, body: unknown): Promise<BrandingView> {
    const input = parseBody(brandingSchema, body);
    if (input.logo !== null) {
      const match = LOGO.exec(input.logo);
      if (!match)
        throw new ValidationError('Upload a PNG, JPEG, WebP or SVG image.', [
          { field: 'logo', code: 'INVALID', message: 'Upload a PNG, JPEG, WebP or SVG image.' },
        ]);
      const base64 = match[2] ?? '';
      const bytes = (base64.length * 3) / 4 - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0);
      if (bytes > MAX_LOGO_BYTES)
        throw new ValidationError('The logo is larger than 64 KB.', [
          { field: 'logo', code: 'TOO_LARGE', message: 'The logo is larger than 64 KB.' },
        ]);
    }
    return this.uow.run(actor, async (tx) => {
      const before = await brandingOf(tx);
      await tx.db
        .update(agency)
        .set({
          logoDataUrl: input.logo,
          logoAlt: input.logo === null ? null : input.logoAlt,
          updatedBy: tx.actor.userId,
          updatedAt: tx.now,
        })
        .where(eq(agency.id, tx.actor.agencyId));
      const after = await brandingOf(tx);
      await tx.audit({
        action: 'platform.branding-changed',
        entityType: 'platform.agency',
        entityId: tx.actor.agencyId,
        before: summary(before),
        after: summary(after),
      });
      return after;
    });
  }
}

/** The audit record names the logo's type and length, not the image. */
function summary(view: BrandingView) {
  return {
    logo: view.logo ? { type: view.logo.slice(5, view.logo.indexOf(';')), length: view.logo.length } : null,
    logoAlt: view.logoAlt,
  };
}

@Controller('platform/branding')
export class BrandingController {
  constructor(private readonly branding: BrandingService) {}

  /** Reading the branding is part of the session (GET /platform/session); changing it is an administrator's. */
  @Put()
  @RequirePermission(PERMISSIONS.platformBrandingManage, 'use')
  replace(@Body() body: unknown, @CurrentActor() a: ActorContext) {
    return this.branding.replace(a, body);
  }
}
