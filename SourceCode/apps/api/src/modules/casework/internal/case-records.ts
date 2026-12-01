import { InvalidTransitionError } from '@ccwis/contracts';
import { Body, Controller, Inject, Injectable, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { z } from 'zod';
import { addCaseRecord, CaseRecordBody } from '../../../common/case-records.js';
import { parseBody } from '../../../common/zod-body.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { assertFamilyWorker, loadCase, members } from './casework.store.js';

const CaseRecordKind = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);

/** Meetings, resource consult reviews and visitation logs on an open service case (increment 104). */
@Injectable()
export class CaseworkRecordsService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
  ) {}

  add(
    actor: ActorContext,
    id: string,
    kind: string,
    answers: Record<string, unknown>,
    caps: readonly string[],
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadCase(tx, id);
      assertFamilyWorker(row, actor.userId, caps);
      if (row.status !== 'open') throw new InvalidTransitionError('The case is not open.');
      const personIds = (await members(tx, id)).map((m) => m.personId);
      const recordId = await addCaseRecord(
        tx,
        { defs: this.defs, codes: this.codes, responses: this.responses },
        { caseSubject: 'casework.service-case', caseId: id, kind, personIds, answers: answers as never },
      );
      await tx.audit({
        action: 'casework.record-added',
        entityType: SERVICE_CASE_RECORD,
        entityId: id,
        after: { recordId, kind },
      });
      return { id };
    });
  }
}

@Controller('casework/cases')
export class CaseworkRecordsController {
  constructor(private readonly records: CaseworkRecordsService) {}

  @Post(':id/records/:kind')
  @RequirePermission('casework.case.use', 'use')
  add(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('kind') kind: string,
    @Body() b: unknown,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    const k = parseBody(CaseRecordKind, kind);
    return this.records.add(a, id, k, parseBody(CaseRecordBody, b).answers, capabilitiesOf(p.permissions));
  }
}
