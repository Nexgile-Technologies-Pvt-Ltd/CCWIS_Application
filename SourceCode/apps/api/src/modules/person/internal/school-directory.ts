import { SCHOOL_DIRECTORY } from '@ccwis/model';
import { Controller, Get, Inject, Injectable } from '@nestjs/common';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { RequirePermission } from '../../authz/authz.api.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { CurrentActor } from '../../platform/platform.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';

const SCHOOLS = 'school';

export interface SchoolEntry {
  readonly key: string;
  readonly name: string;
  readonly line1: string;
  readonly line2: string;
  readonly city: string;
  readonly state: string;
  readonly county: string;
  readonly postalCode: string;
  readonly phone: string;
}

/**
 * The school directory (increment 155; CJAMS "School name*" type-ahead that fills the main office
 * number and the school address, video 3 f0087–f0089): the schools of the `school` code table with
 * their address from `person.school-directory`. Both are configuration an agency loads.
 */
@Injectable()
export class SchoolDirectoryService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
  ) {}

  list(actor: ActorContext): Promise<SchoolEntry[]> {
    return this.uow.run(actor, async (tx) => {
      const values = await this.codes.values(tx, SCHOOLS);
      const out: SchoolEntry[] = [];
      for (const v of values) {
        const hit = (await this.defs.decide(tx, SCHOOL_DIRECTORY.key, { school: v.key })).outputs[0] ?? {};
        const s = (k: string) => (typeof hit[k] === 'string' ? (hit[k] as string) : '');
        out.push({
          key: v.key,
          name: v.label,
          line1: s('line1'),
          line2: s('line2'),
          city: s('city'),
          state: s('state'),
          county: s('county'),
          postalCode: s('postalCode'),
          phone: s('phone'),
        });
      }
      return out;
    });
  }
}

@Controller('person')
export class SchoolDirectoryController {
  constructor(private readonly schools: SchoolDirectoryService) {}

  @Get('school-directory')
  @RequirePermission('person.person.read', 'read')
  list(@CurrentActor() a: ActorContext) {
    return this.schools.list(a);
  }
}
