import type { HealthFieldDef } from './person-health-types.js';

/** Fields several health sub-sections share. */
export const comments: HealthFieldDef = {
  key: 'comments',
  label: 'Comments',
  kind: 'textarea',
};
export const dated = (label = 'Date', required = true): HealthFieldDef => ({
  key: 'recordedOn',
  label,
  kind: 'date',
  column: 'fromOn',
  required,
});
