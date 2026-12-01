import { ACCESS_LEVELS, isPermissionKey } from '@ccwis/contracts';
import { validateDefinition, type WorkflowDefinition } from '@ccwis/engine-workflow';
import { z } from 'zod';
import type { ConfigObjectType } from '../config.api.js';

/**
 * Payload schema per configuration type, checked when a version is added ("Validate" in phase 2
 * §5.1). Cross-object references are checked on submit (`references-resolve` guard).
 */
const key = z.string().regex(/^[a-z][a-z0-9.-]*$/, 'Use lower-case letters, digits, dots and hyphens');

const workflowSchema = z
  .object({
    key,
    version: z.number().int().positive(),
    initial: z.string().min(1),
    states: z
      .array(z.object({ key: z.string().min(1), label: z.string().min(1), terminal: z.boolean().optional() }))
      .min(1),
    transitions: z.array(
      z.object({
        action: z.string().min(1),
        from: z.array(z.string()).min(1),
        to: z.string().min(1),
        roles: z.array(z.string()).optional(),
        guards: z.array(z.string()).optional(),
        approval: z
          .object({ approverRoles: z.array(z.string()).min(1), allowSelfApproval: z.boolean().optional() })
          .optional(),
      }),
    ),
  })
  .passthrough()
  .superRefine((def, ctx) => {
    for (const problem of validateDefinition(def as WorkflowDefinition)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: problem });
    }
  });

const fieldTypes = [
  'text',
  'textarea',
  'number',
  'date',
  'currency',
  'select',
  'radio',
  'checkbox',
  'phone',
  'ssn',
  'multiselect',
] as const;

const formSchema = z.object({
  key,
  version: z.number().int().positive(),
  sections: z
    .array(
      z.object({
        key: z.string().min(1),
        label: z.string().min(1),
        fields: z.array(
          z
            .object({
              key: z.string().min(1),
              label: z.string().min(1),
              type: z.enum(fieldTypes),
              required: z.boolean().optional(),
              codeTable: key.optional(),
            })
            .passthrough(),
        ),
      }),
    )
    .min(1),
});

const codeTableSchema = z
  .object({
    label: z.string().min(1),
    values: z
      .array(
        z.object({
          key,
          label: z.string().min(1),
          sortOrder: z.number().int().optional(),
          federalMapping: z.record(z.string(), z.string()).optional(),
        }),
      )
      .min(1),
  })
  .refine((t) => new Set(t.values.map((v) => v.key)).size === t.values.length, 'Value keys must be unique');

const roleSchema = z.object({
  name: z.string().min(1),
  portal: z.boolean().optional(),
  permissions: z.array(
    z.object({
      key: z.string().refine(isPermissionKey, 'Permission keys look like module.resource.action'),
      level: z.enum(ACCESS_LEVELS),
      scope: z.enum(['own', 'unit', 'county', 'agency']).default('agency'),
    }),
  ),
});

const caseTypeSchema = z.object({
  label: z.string().min(1),
  program: z.string().min(1),
  workflowKey: key,
  formKeys: z.array(key).default([]),
  codeTableKeys: z.array(key).default([]),
});

const ruleSchema = z.object({
  key,
  version: z.number().int().positive(),
  hitPolicy: z.enum(['UNIQUE', 'FIRST', 'COLLECT']),
  inputs: z.array(z.string()).min(1),
  outputs: z.array(z.string()).min(1),
  rules: z.array(
    z.object({ id: z.string(), when: z.array(z.record(z.unknown())), then: z.record(z.unknown()) }),
  ),
});

const opaque = z.record(z.unknown());

export const PAYLOAD_SCHEMAS: Readonly<Record<ConfigObjectType, z.ZodTypeAny>> = {
  workflow: workflowSchema,
  form: formSchema,
  rule: ruleSchema,
  'code-table': codeTableSchema,
  role: roleSchema,
  'case-type': caseTypeSchema,
  notification: opaque,
  letter: opaque,
  interface: opaque,
  numbering: opaque,
};

export type CodeTablePayload = z.infer<typeof codeTableSchema>;
export type RolePayload = z.infer<typeof roleSchema>;
export type CaseTypePayload = z.infer<typeof caseTypeSchema>;
export type FormPayload = z.infer<typeof formSchema>;
