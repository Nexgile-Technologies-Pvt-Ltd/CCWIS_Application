import type { FieldDefinition, FormDefinition } from '@ccwis/engine-forms';

/**
 * Increment 277 (GAP4-38…4-41; decision Q7): the annual review of a subsidy agreement, one form per
 * program. The guardianship form asks the guardianship video's ten Yes/No questions (its wording,
 * with the spacing and the "barriers to employment" slip corrected); the adoption form asks the same
 * ten questions reworded for adoptive parents, as a separate form an agency can configure on its own.
 * Both use the same answer keys so the answers read alike in reports. "Completed", the review date
 * and the three signature dates are columns of `finance.subsidy_annual_review`, not form fields.
 * Workflow `finance.subsidy-review` (guard `answers-complete`).
 */
const yesNo = (key: string, label: string): FieldDefinition => ({
  key,
  label,
  type: 'radio',
  codeTable: 'yes-no',
  required: true,
});

/** The ten questions in the video's order; `who` is the guardian or the adoptive parent. */
const questions = (who: string): FieldDefinition[] => [
  yesNo('legallyResponsible', `${who} is legally responsible for child?`),
  yesNo('financialSupport', `${who} provides financial support for child.`),
  yesNo(
    'residesWith',
    `Child currently resides with ${who.toLowerCase()} (or primary residence if away at school).`,
  ),
  yesNo('attendingSchool', 'Child is currently attending school.'),
  yesNo('documentsProvided', 'Is the required document for education and/or healthcare provided?'),
  yesNo('turns18Within12Months', 'Will the child reach 18th birthday during the next 12 months?'),
  yesNo(
    'disabilityContinuation',
    'Child has a mental or physical disability warranting continuation of assistance?',
  ),
  yesNo('educationProgram', 'Child is enrolled in educational or vocational training program?'),
  yesNo(
    'barriersProgram',
    'Child is participating in a program or activity that removes barriers to employment?',
  ),
  yesNo('formComplete', 'Indicate that the form is complete.'),
];

export const GAP_ANNUAL_REVIEW: FormDefinition = {
  key: 'finance.gap-annual-review',
  version: 1,
  sections: [{ key: 'review', label: 'Annual review', fields: questions('Guardian') }],
};

export const ADOPTION_ANNUAL_REVIEW: FormDefinition = {
  key: 'finance.adoption-annual-review',
  version: 1,
  sections: [{ key: 'review', label: 'Annual review', fields: questions('Adoptive parent') }],
};

export const SUBSIDY_277_FORMS = [GAP_ANNUAL_REVIEW, ADOPTION_ANNUAL_REVIEW] as const;
