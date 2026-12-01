import { Module } from '@nestjs/common';
import { ACCESS_RESOLVER, ROLE_CONFIG_APPLIER, USER_DEACTIVATION, USER_DIRECTORY } from './authz.api.js';
import { DbAccessResolver } from './internal/access-loader.js';
import { PermissionGuard } from './internal/permission.guard.js';
import { DbRoleConfigApplier } from './internal/role-config.applier.js';
import { DbUserDirectory, UserDirectoryController } from './internal/user-directory.js';
import { UserContactController, UserContactService } from './internal/user-contact.js';
import { UserStatusController, UserStatusService } from './internal/user-status.js';
import { PlatformModule } from '../platform/platform.module.js';

/** Module `authz`: roles, permissions, data scope; enforced by a global guard (engineering-standard §6.4). */
@Module({
  imports: [PlatformModule],
  controllers: [UserDirectoryController, UserStatusController, UserContactController],
  providers: [
    PermissionGuard,
    DbUserDirectory,
    // Increment 190 (KIN-32): deactivation hands a user's open work on (modules register listeners).
    UserStatusService,
    // Increment 222 (Q12): the staff work phone, read back through the user directory.
    UserContactService,
    { provide: USER_DEACTIVATION, useExisting: UserStatusService },
    { provide: ROLE_CONFIG_APPLIER, useClass: DbRoleConfigApplier },
    { provide: USER_DIRECTORY, useExisting: DbUserDirectory },
    // Increment 162: recipients' access, for notifications about restricted and sealed records.
    { provide: ACCESS_RESOLVER, useClass: DbAccessResolver },
  ],
  exports: [PermissionGuard, ROLE_CONFIG_APPLIER, USER_DIRECTORY, ACCESS_RESOLVER, USER_DEACTIVATION],
})
export class AuthzModule {}
