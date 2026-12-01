import { cpsTemplateValues } from './assessments-templates.js';
import { CJAMS_PARTICIPANT_ROLES, RELATIONSHIP_TYPE_VALUES } from './person-cjams.js';
/**
 * Code tables used by CPS-IR, shipped as product defaults (DM7, PR10). Keys are permanent; agencies
 * relabel or extend them through change packages. Federal mappings are placeholders until the
 * NCANDS mapping review (P5-Q7).
 */
export interface CodeTableDefault {
  readonly key: string;
  readonly label: string;
  readonly values: readonly { key: string; label: string; federalMapping?: Record<string, string> }[];
}

const v = (key: string, label: string, ncands?: string) => ({
  key,
  label,
  ...(ncands ? { federalMapping: { ncands } } : {}),
});

export const CPS_IR_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'report-channel',
    label: 'How the report was received',
    // Increment 148 (CJAMS "COMMUNICATION *", video 3 at 2m00s): the CJAMS values in the CJAMS
    // order. The earlier product values (online, law-enforcement, walk-in, fax-mail) are retired:
    // reports that hold them keep their key, and the report view still names them (channelLabel).
    values: [
      v('email', 'E-mail'),
      v('face-to-face', 'Face to Face'),
      v('fax', 'Fax'),
      v('hand-delivered', 'Hand Delivered'),
      v('other', 'Other'),
      v('phone', 'Phone'),
      // Increment 173 (CJAMS regression suite Kinship r5, functional handbook §2, Kinship Navigator
      // document): the eleven CJAMS values; video 3 showed the first six.
      v('portal', 'Portal'),
      v('postal-mail', 'Postal Mail'),
      v('roa', 'ROA'),
      v('social-media', 'Social Media'),
      v('uniform-incident-report', 'Uniform Incident Report'),
    ],
  },
  {
    // Pathways a supervisor can choose at screen-in; each needs a row in cps.case-workflow.
    key: 'case-pathway',
    label: 'Pathway',
    values: [
      v('ir', 'Investigative response (IR)'),
      v('ar', 'Family assessment (AR)'),
      v('roh', 'Risk of harm service case (non-CPS)'),
    ],
  },
  {
    key: 'maltreatment-type',
    label: 'Maltreatment type',
    values: [
      v('physical-abuse', 'Physical abuse', '1'),
      v('neglect', 'Neglect', '2'),
      v('medical-neglect', 'Medical neglect', '3'),
      v('sexual-abuse', 'Sexual abuse', '4'),
      v('mental-injury', 'Mental injury (psychological maltreatment)', '5'),
      v('trafficking', 'Sex trafficking', '7'),
      // Non-CPS (model2.json non-cps-risk-of-harm): no NCANDS maltreatment; routes to a service case.
      v('risk-of-harm', 'Risk of harm (non-CPS)'),
    ],
  },
  {
    key: 'participant-role',
    label: 'Role in the report',
    values: [
      v('alleged-victim', 'Alleged victim'),
      v('alleged-maltreator', 'Alleged maltreator'),
      v('household-member', 'Household member'),
      // Request for services households (FD 03): the child and the parents or caregivers.
      v('child', 'Child'),
      v('parent', 'Parent'),
      v('caregiver', 'Caregiver'),
      v('other', 'Other'),
      ...CJAMS_PARTICIPANT_ROLES.map((r) => v(r.key, r.label)),
    ],
  },
  // Increment 143 (CJAMS person profile "Person Role*", video 1 f0014, video 3 f0021): in the
  // household or not. It splits active persons into Active In Household and Active Others.
  {
    key: 'person-role',
    label: 'Person role',
    values: [v('in-household', 'In household'), v('other', 'Other')],
  },
  // Increment 98 (CJAMS intake Contact tab; the videos do not open it): product defaults.
  {
    key: 'intake-contact-type',
    label: 'Intake contact',
    values: [
      v('reporter-callback', 'Call back to the reporter'),
      v('collateral', 'Collateral contact'),
      v('law-enforcement', 'Law enforcement'),
      v('school', 'School'),
      v('medical', 'Medical provider'),
      v('family', 'Family member'),
      v('other', 'Other'),
    ],
  },
  {
    key: 'intake-contact-method',
    label: 'How the contact was made',
    values: [
      v('phone', 'Phone'),
      v('in-person', 'In person'),
      v('email', 'Email'),
      v('text', 'Text message'),
      v('other', 'Other'),
    ],
  },
  {
    key: 'relationship-type',
    label: 'Relationship',
    // Increment 88: biological, adoptive and step variants; inverses and gendered labels are decision tables.
    values: RELATIONSHIP_TYPE_VALUES.map((r) => v(r.key, r.label)),
  },
  {
    key: 'immediate-criterion',
    label: 'Immediate response criteria',
    values: [
      v('fatality-near-fatality', 'Child fatality or near fatality'),
      v('serious-injury', 'Serious injury, other children in the home'),
      v('child-alone', 'Young child left alone'),
      v('out-of-home-setting', 'Maltreatment in an out-of-home setting'),
      v('other-imminent', 'Other imminent danger'),
    ],
  },
  {
    key: 'screen-out-reason',
    label: 'Screen-out reason',
    values: [
      v('no-allegation', 'No maltreatment alleged'),
      v('insufficient-information', 'Insufficient information to locate'),
      v('other-jurisdiction', 'Other jurisdiction'),
      v('duplicate', 'Duplicate of an open report'),
      // Increment 27 (Q17-1): a substance-exposed newborn notification that opens no case.
      v('sen-notification-only', 'Notification only (substance-exposed newborn; Plan of Safe Care referred)'),
    ],
  },
  {
    key: 'contact-type',
    label: 'Contact type',
    values: [
      // Increment 89 (CJAMS): the first face-to-face contact with the alleged victim.
      v('initial-face-to-face', 'Initial face-to-face'),
      v('face-to-face', 'Face-to-face'),
      v('home-visit', 'Home visit'),
      v('phone', 'Phone'),
      v('video', 'Video call'),
      v('collateral', 'Collateral'),
      v('attempted', 'Attempted, not made'),
      // Increment 190 (KIN-44, CJAMS Kinship suite TC_Kinship_004 r37): a note to the record.
      v('note', 'Note'),
    ],
  },
  {
    key: 'finding',
    label: 'Finding',
    values: [
      v('indicated', 'Indicated', 'substantiated'),
      v('unsubstantiated', 'Unsubstantiated', 'unsubstantiated'),
      // Increment 153: CJAMS spelling (v1 @65m42s); the NCANDS mapping is unchanged.
      v('ruled-out', 'Ruled Out', 'unsubstantiated'),
    ],
  },
  {
    key: 'pathway-change-reason',
    label: 'Pathway change reason',
    values: [
      v('new-information', 'New information about severity'),
      v('family-declined', 'Family declined family assessment'),
      v('safety-concern', 'Immediate safety concern'),
      v('other', 'Other (explain in note)'),
    ],
  },
  {
    key: 'appeal-decision',
    label: 'Appeal decision',
    values: [
      v('upheld', 'Finding upheld'),
      v('modified', 'Finding modified'),
      v('overturned', 'Finding overturned'),
    ],
  },
  {
    key: 'expungement-action',
    label: 'Expungement action',
    values: [
      // Increment 172: CJAMS wording (FD01 "Manual Expungement", image 66); each applies to one allegation.
      v('change-to-unsubstantiated', 'Change finding to unsubstantiated unnamed'),
      v('change-to-indicated-unnamed', 'Change finding to indicated unnamed'),
      v('remove-maltreator', 'Remove maltreator from investigation'),
      v('do-not-expunge', 'Do not expunge'),
      v('retention-period-ended', 'Retention period ended (no later report)'),
    ],
  },
  {
    key: 'assessment-type',
    label: 'Assessment',
    // Increment 91: CJAMS SAFE-C and MFIRA (assessment.catalogue names each template's form).
    // Increment 154: every template of the CJAMS CPS-IR "Assessment Template" grid, in its order and
    // with its titles (video v1 @40m38s–40m40s); the product's generic instruments after them.
    // CW-ASMT-009 (client): the generic instrument is told apart from the CJAMS "Safety Assessment"
    // (safe-c) and "Safety Assessment: Out-of-Home Placement" (safe-c-ohp), in the same capitals.
    values: [
      ...cpsTemplateValues(),
      v('safety', 'Safety Assessment: CPS Response'),
      v('risk', 'Risk Assessment: CPS Response'),
    ],
  },
];
