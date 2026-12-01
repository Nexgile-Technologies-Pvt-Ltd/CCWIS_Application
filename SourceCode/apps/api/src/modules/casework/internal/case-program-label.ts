import { Inject, Injectable } from '@nestjs/common';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { PROGRAM_ASSIGNMENTS, type ProgramAssignments } from '../../person/person.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';

export const PROGRAM_LABEL_TABLE = 'casework.case-program-label';

/** One program area's row of `casework.case-program-label`. */
export interface ProgramLabelRule {
  readonly include: boolean;
  readonly order: number;
  readonly code: string;
}

/** A case's program areas for its label (code-table keys, in order) and its combined code. */
export interface CaseProgram {
  readonly programAreas: readonly string[];
  readonly programCode: string;
}

/**
 * Increment 276 (GAP3-18, GAP3-19, GAP4-23): the case's program label, from the case's own program
 * area and the areas open for its people today whose rule says `include` (e.g. "Guardianship
 * assistance, Out of Home" once a guardianship is active), ordered by the rule; the code joins the
 * rules' codes with "/" (e.g. "GA/OOH"). Pure.
 */
export function caseProgramOf(
  caseArea: string,
  openAreas: readonly string[],
  rule: (area: string) => ProgramLabelRule,
): CaseProgram {
  const areas = [...new Set([caseArea, ...openAreas.filter((a) => rule(a).include)])].filter(Boolean);
  areas.sort((a, b) => rule(a).order - rule(b).order);
  return {
    programAreas: areas,
    programCode: areas
      .map((a) => rule(a).code)
      .filter(Boolean)
      .join('/'),
  };
}

/** Increment 276: the program label of service cases, for the case lists and the case header. */
@Injectable()
export class CaseProgramLabels {
  constructor(
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(PROGRAM_ASSIGNMENTS) private readonly programs: ProgramAssignments,
  ) {}

  async of(
    tx: Tx,
    rows: readonly { readonly id: string; readonly programArea: string }[],
  ): Promise<Map<string, CaseProgram>> {
    const rules = new Map<string, ProgramLabelRule>();
    const rule = (area: string) => rules.get(area) ?? { include: false, order: 99, code: '' };
    const out = new Map<string, CaseProgram>();
    for (const r of rows) {
      const open = (await this.programs.areasOn?.(tx, SERVICE_CASE_RECORD, r.id)) ?? [];
      for (const area of [r.programArea, ...open]) {
        if (rules.has(area)) continue;
        const o = (await this.defs.decide(tx, PROGRAM_LABEL_TABLE, { programArea: area })).outputs[0];
        rules.set(area, {
          include: o?.['include'] === true,
          order: Number(o?.['order'] ?? 99),
          code: String(o?.['code'] ?? ''),
        });
      }
      out.set(r.id, caseProgramOf(r.programArea, open, rule));
    }
    return out;
  }
}
