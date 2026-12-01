import { Module } from '@nestjs/common';
import { AuthzModule } from '../authz/authz.module.js';
import { PlatformModule } from '../platform/platform.module.js';
import { INBOUND_HANDLERS, OUTBOUND_FILES } from './interfaces.api.js';
import { AdapterConfigService } from './internal/adapter-config.service.js';
import { ExchangeLogService } from './internal/exchange-log.service.js';
import { InboundIntakeService } from './internal/inbound-intake.service.js';
import { InterfacesController } from './internal/interfaces.controller.js';
import { InboundHandlers, OutboundFilesService } from './internal/outbound-files.js';

/**
 * Module `interfaces` (increment 166; engineering-standard §1, §6.7): the adapter framework's
 * administration, exchange log, inbound intake and the frozen outbound files. Delivery runs in the
 * worker (apps/worker/src/adapters), outside every business transaction.
 */
@Module({
  imports: [PlatformModule, AuthzModule],
  controllers: [InterfacesController],
  providers: [
    AdapterConfigService,
    ExchangeLogService,
    InboundIntakeService,
    OutboundFilesService,
    { provide: OUTBOUND_FILES, useExisting: OutboundFilesService },
    InboundHandlers,
    { provide: INBOUND_HANDLERS, useExisting: InboundHandlers },
  ],
  exports: [OUTBOUND_FILES, INBOUND_HANDLERS],
})
export class InterfacesModule {}
