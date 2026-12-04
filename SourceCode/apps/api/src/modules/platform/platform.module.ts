import { Module } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../infrastructure/app-config.js';
import { AddressGeocoderService, ProviderAllowance } from './internal/address-geocoder.js';
import { AddressLookupController, AddressLookupService } from './internal/address-lookup.js';
import { BrandingController, BrandingService } from './internal/branding.js';
import { AuthenticationGuard } from './internal/authentication.guard.js';
import { OidcTokenVerifier } from './internal/oidc-token-verifier.js';
import { OrgLevelsController, OrgLevelsService } from './internal/org-levels.js';
import { DbOrgUnitReader, OrgUnitsController, OrgUnitsService } from './internal/org-units.js';
import { SessionController } from './internal/session.controller.js';
import { DbTenantCalendar } from './internal/tenant-calendar.js';
import { ADDRESS_GEOCODER, ORG_UNITS, TENANT_CALENDAR, TOKEN_VERIFIER } from './platform.api.js';

/** Module `platform`: tenant, session identity, users (engineering-standard §1). */
@Module({
  controllers: [
    SessionController,
    OrgUnitsController,
    OrgLevelsController,
    BrandingController,
    AddressLookupController,
  ],
  providers: [
    {
      provide: TOKEN_VERIFIER,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) =>
        new OidcTokenVerifier(config.OIDC_ISSUER, config.OIDC_AUDIENCE, undefined, config.OIDC_JWKS_URL),
    },
    { provide: TENANT_CALENDAR, useClass: DbTenantCalendar },
    { provide: ORG_UNITS, useClass: DbOrgUnitReader },
    OrgUnitsService,
    OrgLevelsService,
    BrandingService,
    AddressLookupService,
    ProviderAllowance,
    AddressGeocoderService,
    { provide: ADDRESS_GEOCODER, useExisting: AddressGeocoderService },
    AuthenticationGuard,
  ],
  exports: [AuthenticationGuard, TOKEN_VERIFIER, TENANT_CALENDAR, ORG_UNITS, ADDRESS_GEOCODER],
})
export class PlatformModule {}
