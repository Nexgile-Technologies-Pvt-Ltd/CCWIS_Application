import { ForbiddenError, NotFoundError } from '@ccwis/contracts';
import { person } from '@ccwis/db';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, satisfies } from '../../authz/authz.api.js';
import {
  DOCUMENT_SUBJECTS,
  type Permissions,
  SUBJECT_ACCESS_REGISTRY,
  type SubjectAccessChecker,
  type SubjectAccessRegistry,
} from '../../documents/documents.api.js';
import { SEALED_READ } from './profile-sections.js';

/**
 * Increment 140: a person's documents need `person.person.read`; a sealed identity (an adopted
 * child's birth identity, Q29-2) is closed without `casework.sealed.read`. Registered with the
 * documents module at start-up.
 */
@Injectable()
export class PersonSubjectAccess implements SubjectAccessChecker, OnModuleInit {
  readonly subjectTypes = [DOCUMENT_SUBJECTS.person];

  constructor(@Inject(SUBJECT_ACCESS_REGISTRY) private readonly registry: SubjectAccessRegistry) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async assertCanRead(tx: Tx, personId: string, permissions: Permissions): Promise<void> {
    if (!satisfies(permissions?.get('person.person.read'), 'read'))
      throw new ForbiddenError('You do not have access to person records.');
    const [row] = await tx.db
      .select({ sealedAt: person.sealedAt })
      .from(person)
      .where(and(eq(person.id, personId), isNull(person.deletedAt)));
    if (!row) throw new NotFoundError('Person not found');
    if (row.sealedAt && !capabilitiesOf(permissions).includes(SEALED_READ))
      throw new ForbiddenError('This record is sealed.');
  }
}
