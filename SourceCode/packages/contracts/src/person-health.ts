/**
 * Person profile › Health sub-sections (spec C-2.5, part B §B9; video 10 validation): the field and
 * sub-section types with their helpers (person-health-types.ts) and the definitions in the
 * reference's sub-menu order (person-health-sections.ts). Split so the definitions import the types
 * without a circular import.
 */
export * from './person-health-types.js';
export { HEALTH_SUBSECTIONS, healthSubsection } from './person-health-sections.js';
