/** The configured permanency review form (increment 26), synthetic. */
export const PERMANENCY_REVIEW_FORM = {
  definition: {
    key: 'casework.permanency-review',
    version: 1,
    sections: [
      {
        key: 'review',
        label: 'Permanency plan review',
        fields: [
          { key: 'remainsAppropriate', label: 'The permanency plan remains the right one', type: 'checkbox' },
          {
            key: 'progress',
            label: 'Progress toward alleviating the causes of the placement',
            type: 'textarea',
            required: true,
          },
        ],
      },
    ],
  },
  version: 1,
};
