import { type Clock, CLOCK, ForbiddenError, ValidationError } from '@ccwis/contracts';
import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  PayloadTooLargeException,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { PERMISSIONS, RequirePermission, satisfies } from '../../authz/authz.api.js';
import {
  ADDRESS_GEOCODER,
  type AddressGeocoder,
  CurrentActor,
  CurrentPrincipal,
  type Principal,
  TENANT_CALENDAR,
  type TenantCalendar,
} from '../../platform/platform.api.js';
import { DEVICE_HEADER, MOBILE_PERMISSIONS } from '../mobile.api.js';
import { Briefcase } from './briefcase.js';
import { CommandRunner } from './commands.js';
import { DeviceRegistration, DeviceRegistry } from './devices.js';
import { MobileConfig } from './mobile-config.js';
import { FIELD_DOCUMENTS, type FieldDocuments } from '../../documents/documents.api.js';

/** C19: the homes the device draws on the map, from its own briefcase (at most 50). */
const MapRequest = z.object({
  width: z.number().int().min(200).max(1280),
  height: z.number().int().min(200).max(1280),
  pins: z
    .array(
      z.object({
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
        label: z.string().regex(/^[A-Za-z0-9]{1,3}$/),
      }),
    )
    .min(1)
    .max(50),
});
/** The map provider's attribution, shown under the map (its free plan asks for it). */
const MAP_ATTRIBUTION = 'Powered by Geoapify · © OpenStreetMap contributors';

/** C7: the parts a device asks URLs for. */
const PartNumbers = z.object({ partNumbers: z.array(z.number().int().min(1).max(10_000)).min(1).max(20) });
/** Technical documentation §6.5: at most 25 commands (and 1 MB, applyRequestLimits) per request. */
const MAX_COMMANDS = 25;

const Held = z.object({
  held: z.object({
    cases: z
      .array(z.object({ kind: z.enum(['cps', 'service']), id: z.string().uuid(), version: z.number() }))
      .max(2000),
    contacts: z.array(z.object({ id: z.string().uuid(), version: z.number() })).max(50000),
    referenceData: z.array(z.object({ key: z.string(), version: z.number() })).max(500),
    forms: z
      .array(z.object({ key: z.string(), version: z.number() }))
      .max(500)
      .optional(),
  }),
});
const Commands = z.object({ commands: z.array(z.unknown()) });
const Kind = z.enum(['cps', 'service']);

const deviceIdOf = (header: string | undefined): string => {
  const parsed = z.string().uuid().safeParse(header);
  if (!parsed.success)
    throw new ValidationError('Send the registered device id.', [
      { field: DEVICE_HEADER, code: 'REQUIRED', message: 'Send the x-device-id header.' },
    ]);
  return parsed.data;
};

/**
 * The CCWIS Field mobile app's API (technical documentation §6.1; API contract §3–§10). Every call
 * needs `mobile.app.use`; device administration needs `mobile.device.manage`.
 */
@Controller('mobile')
export class MobileController {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly config: MobileConfig,
    private readonly devices: DeviceRegistry,
    private readonly briefcase: Briefcase,
    private readonly commands: CommandRunner,
    @Inject(FIELD_DOCUMENTS) private readonly documents: FieldDocuments,
    @Inject(ADDRESS_GEOCODER) private readonly geocoder: AddressGeocoder,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Reachability and server time (§3.2): the app measures its clock offset from it. */
  @Get('ping')
  @RequirePermission(MOBILE_PERMISSIONS.use, 'use')
  ping() {
    return { serverTime: this.clock.now().toISOString() };
  }

  /** Session, settings, minimum version, reference-data versions and this device's status (§5). */
  @Get('bootstrap')
  @RequirePermission(MOBILE_PERMISSIONS.use, 'use')
  bootstrap(
    @CurrentActor() actor: ActorContext,
    @CurrentPrincipal() principal: Principal,
    @Headers(DEVICE_HEADER) deviceHeader?: string,
  ) {
    const deviceId = deviceIdOf(deviceHeader);
    return this.uow.run(actor, async (tx) => {
      const { settings, minimumAppVersion } = await this.config.settings(tx);
      return {
        session: {
          userId: principal.userId,
          displayName: principal.displayName,
          agencyName: principal.agencyName,
          roles: principal.roles,
          permissions: Object.fromEntries(principal.permissions ?? []),
          timeZone: await this.calendar.timeZone(tx),
        },
        settings,
        minimumAppVersion,
        referenceData: await this.briefcase.referenceVersions(tx),
        device: { status: await this.devices.status(tx, deviceId) },
        conflictRules: await this.config.conflictRules(tx),
      };
    });
  }

  @Get('briefcase')
  @RequirePermission(MOBILE_PERMISSIONS.use, 'use')
  async snapshot(
    @CurrentActor() actor: ActorContext,
    @CurrentPrincipal() principal: Principal,
    @Headers(DEVICE_HEADER) deviceHeader?: string,
  ) {
    const deviceId = deviceIdOf(deviceHeader);
    await this.devices.check(actor, deviceId);
    return this.briefcase.snapshot(this.on(actor, deviceId), principal);
  }

  @Post('changes')
  @HttpCode(200)
  @RequirePermission(MOBILE_PERMISSIONS.use, 'use')
  async changes(
    @Body() body: unknown,
    @CurrentActor() actor: ActorContext,
    @CurrentPrincipal() principal: Principal,
    @Headers(DEVICE_HEADER) deviceHeader?: string,
  ) {
    const deviceId = deviceIdOf(deviceHeader);
    const { held } = parseBody(Held, body);
    await this.devices.check(actor, deviceId);
    return this.briefcase.changes(this.on(actor, deviceId), principal, held);
  }

  @Post('commands')
  @HttpCode(200)
  @RequirePermission(MOBILE_PERMISSIONS.use, 'use')
  async run(
    @Body() body: unknown,
    @CurrentActor() actor: ActorContext,
    @CurrentPrincipal() principal: Principal,
    @Headers(DEVICE_HEADER) deviceHeader?: string,
  ) {
    const deviceId = deviceIdOf(deviceHeader);
    const { commands } = parseBody(Commands, body);
    const { settings } = await this.uow.run(actor, (tx) => this.config.settings(tx));
    if (commands.length > Math.min(MAX_COMMANDS, settings.batchMaxCommands))
      throw new PayloadTooLargeException('Send at most 25 commands or 1 MB per request.');
    await this.devices.check(actor, deviceId);
    return this.commands.run(actor, principal, deviceId, commands);
  }

  /**
   * A fresh upload URL for an upload that has not completed (§9; C7). It needs the upload permission
   * as well, as the web's upload request does (documents.controller.ts).
   */
  @Post('files/:documentId/upload-url')
  @HttpCode(200)
  @RequirePermission(MOBILE_PERMISSIONS.use, 'use')
  async uploadUrl(
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @CurrentActor() actor: ActorContext,
    @CurrentPrincipal() principal: Principal,
    @Headers(DEVICE_HEADER) deviceHeader?: string,
  ) {
    return this.documents.freshUploadUrl(await this.uploader(actor, principal, deviceHeader), documentId);
  }

  /**
   * C7 (MOB-ATT-06): starts or resumes an upload in parts; the answer names the parts CCWIS holds,
   * so a broken upload resumes from the last confirmed part. The same checks as upload-url.
   */
  @Post('files/:documentId/multipart')
  @HttpCode(200)
  @RequirePermission(MOBILE_PERMISSIONS.use, 'use')
  async multipart(
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @CurrentActor() actor: ActorContext,
    @CurrentPrincipal() principal: Principal,
    @Headers(DEVICE_HEADER) deviceHeader?: string,
  ) {
    const on = await this.uploader(actor, principal, deviceHeader);
    return this.documents.multipart(on, documentId);
  }

  /** C7: signed URLs for parts of an upload in parts (`{ "partNumbers": [1, 2] }`, at most 20). */
  @Post('files/:documentId/multipart/urls')
  @HttpCode(200)
  @RequirePermission(MOBILE_PERMISSIONS.use, 'use')
  async partUrls(
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @Body() body: unknown,
    @CurrentActor() actor: ActorContext,
    @CurrentPrincipal() principal: Principal,
    @Headers(DEVICE_HEADER) deviceHeader?: string,
  ) {
    const on = await this.uploader(actor, principal, deviceHeader);
    return this.documents.partUrls(on, documentId, parseBody(PartNumbers, body).partNumbers);
  }

  /**
   * C19 (MOB-GEO-03): a map of the pins the device sends (its clients' homes, from its briefcase),
   * drawn by the address provider so its key stays here. `available` is false when the agency has
   * not turned geocoding on, or the provider cannot answer now; the app then shows the list only.
   */
  @Post('map')
  @HttpCode(200)
  @RequirePermission(MOBILE_PERMISSIONS.use, 'use')
  async map(
    @Body() body: unknown,
    @CurrentActor() actor: ActorContext,
    @Headers(DEVICE_HEADER) deviceHeader?: string,
  ) {
    const input = parseBody(MapRequest, body);
    await this.devices.check(actor, deviceIdOf(deviceHeader));
    if (!this.geocoder.enabled) return { available: false };
    try {
      const png = await this.geocoder.staticMap(input.pins, input.width, input.height);
      return {
        available: true,
        contentType: 'image/png',
        base64: png.toString('base64'),
        attribution: MAP_ATTRIBUTION,
      };
    } catch {
      return { available: false };
    }
  }

  /** Register or update this device (§10). A blocked device still learns its status here. */
  @Post('devices')
  @HttpCode(200)
  @RequirePermission(MOBILE_PERMISSIONS.use, 'use')
  register(@Body() body: unknown, @CurrentActor() actor: ActorContext) {
    return this.devices.register(actor, parseBody(DeviceRegistration, body));
  }

  /** MOB-BRF-02: add a case the worker may read to their briefcase. */
  @Post('briefcase/cases/:kind/:id')
  @HttpCode(200)
  @RequirePermission(MOBILE_PERMISSIONS.use, 'use')
  async addCase(
    @Param('kind') kind: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: ActorContext,
    @CurrentPrincipal() principal: Principal,
    @Headers(DEVICE_HEADER) deviceHeader?: string,
  ) {
    const deviceId = deviceIdOf(deviceHeader);
    await this.devices.check(actor, deviceId);
    return this.briefcase.add(this.on(actor, deviceId), principal, parseBody(Kind, kind), id);
  }

  /** MOB-BRF-02: remove a case from the briefcase. */
  @Delete('briefcase/cases/:kind/:id')
  @HttpCode(204)
  @RequirePermission(MOBILE_PERMISSIONS.use, 'use')
  async removeCase(
    @Param('kind') kind: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() actor: ActorContext,
    @Headers(DEVICE_HEADER) deviceHeader?: string,
  ): Promise<void> {
    const deviceId = deviceIdOf(deviceHeader);
    await this.devices.check(actor, deviceId);
    await this.briefcase.remove(this.on(actor, deviceId), parseBody(Kind, kind), id);
  }

  /** Device administration in the CCWIS web app (C12); not called by the mobile app. */
  @Get('admin/devices')
  @RequirePermission(MOBILE_PERMISSIONS.manageDevices, 'use')
  listDevices(@CurrentActor() actor: ActorContext) {
    return this.devices.list(actor);
  }

  @Post('admin/devices/:id/revoke')
  @HttpCode(200)
  @RequirePermission(MOBILE_PERMISSIONS.manageDevices, 'use')
  revoke(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: ActorContext) {
    return this.devices.setStatus(actor, id, 'revoked');
  }

  @Post('admin/devices/:id/wipe')
  @HttpCode(200)
  @RequirePermission(MOBILE_PERMISSIONS.manageDevices, 'use')
  wipe(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: ActorContext) {
    return this.devices.setStatus(actor, id, 'wipe');
  }

  /** A device's upload call: the upload permission, as the web's upload request needs, and a device in use. */
  private async uploader(
    actor: ActorContext,
    principal: Principal,
    deviceHeader?: string,
  ): Promise<ActorContext> {
    const deviceId = deviceIdOf(deviceHeader);
    if (!satisfies(principal.permissions?.get(PERMISSIONS.documentsDocumentUpload), 'use'))
      throw new ForbiddenError('You do not have permission to do this.');
    await this.devices.check(actor, deviceId);
    return this.on(actor, deviceId);
  }

  /** The actor with the device it calls from, so audit entries name it (MOB-SEC-08). */
  private on(actor: ActorContext, deviceId: string): ActorContext {
    return { ...actor, device: { deviceId, commandId: null, capturedAt: null } };
  }
}
