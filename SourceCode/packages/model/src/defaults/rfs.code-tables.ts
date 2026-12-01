import { CJAMS_CANDIDACY_CRITERIA } from './service-plan-cjams.js';
import { CJAMS_SUB_PROGRAM_AREAS } from './person-cjams.js';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

export const RFS_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'rfs-type',
    label: 'Request for services type',
    // Increment 87: the CJAMS screen-to-column mapping defines ASCRS (closes Q7-2).
    values: [
      { key: 'in-home-services', label: 'In-home services' },
      { key: 'non-cps', label: 'Non-CPS services' },
      { key: 'history-clearance', label: 'CPS history clearance' },
      { key: 'icpc', label: 'Interstate placement (ICPC)' },
      { key: 'icama', label: 'Interstate adoption assistance (ICAMA)' },
      { key: 'private-adoption-subsidy', label: 'Private adoption subsidy' },
      { key: 'ascrs', label: 'Adoption search, contact and reunion services (ASCRS)' },
    ],
  },
  {
    // Increment 87 (CJAMS RFS intake: In Home Services accordion).
    key: 'in-home-subtype',
    label: 'In-home services sub-type',
    values: [
      { key: 'request-of-other-agency', label: 'Request of other agency' },
      { key: 'interagency-family-preservation', label: 'Interagency family preservation services' },
      { key: 'consolidated-services', label: 'Consolidated services' },
      { key: 'services-to-family-and-children', label: 'Services to families and children' },
      { key: 'voluntary-placement', label: 'Voluntary placement' },
      { key: 'cina-petition', label: 'Request to file a dependency petition' },
      { key: 'independent-living-aftercare', label: 'Independent living aftercare services' },
    ],
  },
  {
    // Increment 87: who made the report (CJAMS reporter Role; NCANDS report source categories).
    key: 'reporter-role',
    label: 'Reporter role',
    values: [
      { key: 'anonymous', label: 'Anonymous reporter', federalMapping: { ncands: '88' } },
      { key: 'child-day-care', label: 'Child day care provider', federalMapping: { ncands: '10' } },
      { key: 'education', label: 'Education personnel', federalMapping: { ncands: '05' } },
      { key: 'friend-neighbor', label: 'Friends / neighbor', federalMapping: { ncands: '15' } },
      {
        key: 'legal-law-enforcement',
        label: 'Legal, law enforcement, or criminal justice person',
        federalMapping: { ncands: '04' },
      },
      { key: 'medical', label: 'Medical personnel', federalMapping: { ncands: '02' } },
      { key: 'mental-health', label: 'Mental health personnel', federalMapping: { ncands: '03' } },
      { key: 'other-relative', label: 'Other relative', federalMapping: { ncands: '14' } },
      { key: 'parent', label: 'Parent', federalMapping: { ncands: '13' } },
      { key: 'alleged-victim', label: 'Alleged victim', federalMapping: { ncands: '12' } },
      { key: 'alleged-perpetrator', label: 'Alleged perpetrator', federalMapping: { ncands: '16' } },
      { key: 'social-services', label: 'Social services personnel', federalMapping: { ncands: '01' } },
      { key: 'substitute-care', label: 'Substitute care provider', federalMapping: { ncands: '11' } },
      { key: 'other', label: 'Other', federalMapping: { ncands: '88' } },
      { key: 'unknown', label: 'Unknown or missing', federalMapping: { ncands: '99' } },
    ],
  },
  {
    key: 'service-basis',
    label: 'Basis for services',
    values: [
      { key: 'voluntary', label: 'Voluntary' },
      { key: 'court-ordered', label: 'Court-ordered' },
    ],
  },
  {
    key: 'program-area',
    label: 'Program area',
    values: [
      { key: 'in-home-services', label: 'In-home services' },
      { key: 'child-protection', label: 'Child protection' },
      { key: 'kinship-navigation', label: 'Kinship navigation' },
      { key: 'adoption', label: 'Adoption' },
      { key: 'icpc-courtesy', label: 'ICPC courtesy supervision' },
      // Increment 145 (CJAMS Program Area list, v3 f0063): the out-of-home program.
      { key: 'out-of-home', label: 'Out of Home' },
      // Increment 276 (GAP3-20): opened by the system when a guardianship becomes active.
      { key: 'guardianship-assistance', label: 'Guardianship assistance' },
      // Increment 234 (OOH-25): the parents' program after a child's removal is approved.
      { key: 'auxiliary-services', label: 'Auxiliary services' },
    ],
  },
  {
    key: 'sub-program-area',
    label: 'Sub program area',
    values: [
      { key: 'family-preservation', label: 'Family preservation services' },
      { key: 'ongoing-cps', label: 'Ongoing child protection' },
      { key: 'sen', label: 'Substance-exposed newborn' },
      { key: 'formal', label: 'Formal' },
      { key: 'informal', label: 'Informal' },
      { key: 'none', label: 'None' },
      { key: 'post-adoption', label: 'Post-adoption services' },
      { key: 'icpc-incoming', label: 'Placed here by another state' },
      ...CJAMS_SUB_PROGRAM_AREAS,
      // Increment 234 (OOH-25): the one sub program area under Auxiliary services.
      {
        key: 'parent-guardian-out-of-home',
        label: 'Parent or guardian of a child in out-of-home placement',
      },
    ],
  },
  {
    key: 'case-member-role',
    label: 'Role in the case',
    values: [
      { key: 'child', label: 'Child' },
      { key: 'parent', label: 'Parent' },
      { key: 'caregiver', label: 'Caregiver' },
      { key: 'other', label: 'Other household member' },
      // Video 10 validation (C-1.3): carried from the report's participant role.
      { key: 'initial-contact-caregiver', label: 'Initial contact caregiver' },
    ],
  },
  {
    key: 'candidacy-criterion',
    label: 'Candidacy criterion',
    values: [
      // Increment 151: exactly the CJAMS list (the four earlier product values are retired).
      ...CJAMS_CANDIDACY_CRITERIA,
    ],
  },
  {
    key: 'ebp-category',
    label: 'Evidence-based practice category',
    values: [
      { key: 'mental-health', label: 'Mental health' },
      { key: 'substance-use', label: 'Substance use' },
      { key: 'in-home-parent-skills', label: 'In-home parent skill-based' },
      { key: 'kinship-navigator', label: 'Kinship navigator' },
    ],
  },
  {
    key: 'service-closure-reason',
    label: 'Reason for closing a service case',
    values: [
      { key: 'goals-met', label: 'Goals met' },
      { key: 'family-declined', label: 'Family declined further services' },
      { key: 'moved', label: 'Family moved out of the jurisdiction' },
      { key: 'transferred', label: 'Transferred to another case or agency' },
      { key: 'other', label: 'Other' },
    ],
  },
];
