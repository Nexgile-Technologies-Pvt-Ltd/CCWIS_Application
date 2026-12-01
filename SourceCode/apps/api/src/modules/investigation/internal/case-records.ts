import { Body, Controller, Inject, Injectable, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { z } from 'zod';
import { addCaseRecord, CaseRecordBody } from '../../../common/case-records.js';
import { parseBody } from '../../../common/zod-body.js';
import type { ActorContext } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, RequirePermission } from '../../authz/authz.api.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { INVESTIGATION_RECORD } from '../investigation.api.js';
import { InvestigationService } from './investigation.service.js';
import { participants } from './investigation.store.js';

const CaseRecordKind = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);

/** Meetings, resource consult reviews and visitation logs on an open CPS case (increment 104). */
@Injectable()
export class InvestigationRecordsService {
  constructor(
    private readonly cases: InvestigationService,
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
    return this.cases.work(actor, id, caps, async (tx) => {
      const personIds = (await participants(tx, id)).map((p) => p.personId);
      const recordId = await addCaseRecord(
        tx,
        { defs: this.defs, codes: this.codes, responses: this.responses },
        { caseSubject: 'investigation.case', caseId: id, kind, personIds, answers: answers as never },
      );
      await tx.audit({
        action: 'investigation.record-added',
        entityType: INVESTIGATION_RECORD,
        entityId: id,
        after: { recordId, kind },
      });
    });
  }
}

@Controller('investigation/cases')
export class InvestigationRecordsController {
  constructor(private readonly records: InvestigationRecordsService) {}

  @Post(':id/records/:kind')
  @RequirePermission('investigation.case.use', 'use')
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
