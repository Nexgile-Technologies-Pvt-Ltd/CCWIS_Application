import type { FieldDefinition, FormDefinition } from '@ccwis/engine-forms';

/**
 * Increment 274 (GAP1-34, GAP1-47): the guardianship agreement's finalization checklist, as the
 * video asks it (generic names: cash assistance (TANF), the income-assistance agency). With "No" to
 * cash assistance only the first question is asked; "Yes" asks the amount, whether the
 * income-assistance agency was notified and whether child support was notified of the custody and
 * guardianship; a notified income-assistance agency asks the date and whether the relative
 * caregiver was told to contact child support. The amount is in cents (money is integer cents).
 */
const yesNo = (key: string, label: string, extra: Partial<FieldDefinition> = {}): FieldDefinition => ({
  key,
  label,
  type: 'radio',
  codeTable: 'yes-no',
  required: true,
  ...extra,
});
const yesNoNa = (key: string, label: string, extra: Partial<FieldDefinition> = {}): FieldDefinition => ({
  key,
  label,
  type: 'radio',
  codeTable: 'yes-no-na',
  required: true,
  ...extra,
});
const onTanf = { field: 'tanf', equals: 'yes' } as const;
const notified = { field: 'incomeAgencyNotified', equals: 'yes' } as const;

export const GAP_FINALIZATION_CHECKLIST: FormDefinition = {
  key: 'finance.gap-finalization-checklist',
  version: 1,
  sections: [
    {
      key: 'finalization',
      label: 'Finalization checklist',
      fields: [
        yesNo('tanf', 'Is the child receiving cash assistance (TANF)?'),
        {
          key: 'tanfAmountCents',
          label: 'Cash assistance (TANF) amount',
          type: 'currency',
          min: 0,
          required: true,
          visibleWhen: onTanf,
        },
        yesNo('incomeAgencyNotified', 'Has the income-assistance agency been notified?', {
          visibleWhen: onTanf,
        }),
        {
          key: 'incomeAgencyNotifiedOn',
          label: 'Date the income-assistance agency was notified',
          type: 'date',
          required: true,
          visibleWhen: { all: [onTanf, notified] },
        },
        yesNoNa('caregiverToldChildSupport', 'Relative caregiver notified to contact child support', {
          visibleWhen: { all: [onTanf, notified] },
        }),
        yesNoNa('childSupportNotified', 'Child support has been notified of the custody and guardianship', {
          visibleWhen: onTanf,
        }),
      ],
    },
  ],
};

export const SUBSIDY_274_FORMS = [GAP_FINALIZATION_CHECKLIST] as const;
