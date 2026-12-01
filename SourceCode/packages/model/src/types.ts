import type { AccessLevel } from '@ccwis/contracts';

/** Specs generated from the prototype model (model2.json). Hand-written types; generated data. */
export interface RoleSpec {
  readonly id: string;
  readonly name: string;
  readonly portal: boolean;
  readonly restricted: boolean;
  /** Access level per functional area, from the prototype's access matrix. */
  readonly access: Readonly<Record<string, AccessLevel>>;
}

export interface WorkflowSpec {
  readonly id: string;
  readonly name: string;
  readonly group: string;
  readonly caseType: string | null;
  readonly stages: readonly string[];
  readonly roles: readonly string[];
  readonly pages: readonly { readonly id: string; readonly kind: 'stage' | 'record' }[];
}

export interface ScreenSpec {
  readonly id: string;
  readonly module: string;
  readonly name: string;
  readonly route: string | null;
  readonly sections: readonly { readonly label: string; readonly fields: readonly string[] }[];
  readonly actions: readonly string[];
  readonly statuses: readonly string[];
}
