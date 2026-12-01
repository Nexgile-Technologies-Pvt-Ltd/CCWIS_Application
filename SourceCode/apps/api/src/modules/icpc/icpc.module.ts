import { IcpcPersonMerge } from './internal/icpc-person-merge.js';
import { Module } from '@nestjs/common';
import { IcpcApprovalUnits } from './internal/icpc-approval-units.js';
import { AuthzModule } from '../authz/authz.module.js';
import { CaseworkModule } from '../casework/casework.module.js';
import { ConfigModule } from '../config/config.module.js';
import { PersonModule } from '../person/person.module.js';
import { PlatformModule } from '../platform/platform.module.js';
import { WorkflowModule } from '../workflow/workflow.module.js';
import { IcpcAdministration } from './internal/icpc-administration.js';
import { IcpcController } from './internal/icpc.controller.js';
import { IcpcRequests } from './internal/icpc-requests.js';
import { IcpcRequestExtras } from './internal/icpc-request-extras.js';
import { IcpcIncoming } from './internal/icpc-incoming.js';
import { IcpcCourtesy } from './internal/icpc-courtesy.js';
import { IcpcCaseworkLink } from './internal/casework-link.js';
import { IcpcIncomingController } from './internal/icpc-incoming.controller.js';

/** Module `icpc`: the Interstate Compact on the Placement of Children; outgoing requests first (increment 49). */
@Module({
  imports: [WorkflowModule, PersonModule, PlatformModule, AuthzModule, CaseworkModule, ConfigModule],
  controllers: [IcpcController, IcpcIncomingController],
  providers: [
    IcpcPersonMerge,
    IcpcApprovalUnits,
    IcpcRequests,
    IcpcRequestExtras,
    IcpcAdministration,
    IcpcIncoming,
    IcpcCourtesy,
    IcpcCaseworkLink,
  ],
})
export class IcpcModule {}
