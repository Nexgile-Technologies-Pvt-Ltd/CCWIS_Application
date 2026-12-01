import type { DecisionTable } from '@ccwis/engine-rules';
import type { FieldDefinition, FormDefinition, RatingAnchor } from '@ccwis/engine-forms';
import { prefilled } from './assessments-common.js';
import { say } from './assessments-screening.js';

/**
 * Increment 208 (docs/briefs/instruments/208.md A): the Life Skills Assessment, in the reference
 * wording (owner decision Q5). For youth aged 14 and over in out-of-home care (catalogue gating
 * `out-of-home`; the ages are the rule `assessment.youth-ages`); the worker enters the answers. Every
 * item is rated No … Yes (1–5) and required; the form rail shows each domain's average (optional,
 * the scoring config; the video shows no score).
 */

const FIVE: readonly RatingAnchor[] = ['No', 'Mostly No', 'Somewhat', 'Mostly Yes', 'Yes'].map(
  (label, i) => ({ value: i + 1, label }),
);

const DAILY_LIVING: readonly string[] = [
  'I know where to go to get on the internet',
  'I can find what I need on the Internet.',
  'I know how to use my email account.',
  'I can create, save, print and send computer documents.',
  'I know the risks of meeting someone in person that I met online.',
  "I would not post pictures or messages if I thought it would hurt someone's feelings.",
  'If someone sent me messages online that made me feel bad or scared, I would know what to do or who to tell.',
  'I know at least one Adult, other than my worker, who would take my call in the middle of the night if I had an emergency.',
  'An adult I trust, other than my worker, checks in with me regularly.',
  'When I shop for food, I take a list and I compare prices.',
  'I can make meals with or without using a recipe.',
  'I think about what I eat and how it impacts my health.',
  'I understand how to read food product labels to see how much fat, sugar, salt, and calories the food has.',
  'I know how to do my own laundry.',
  'I keep my living space clean.',
  'I know the products to use when cleaning the bathroom and kitchen.',
  'I know how to use a fire extinguisher.',
];

const SELF_CARE: readonly string[] = [
  'I can take care of my own minor injuries and illnesses.',
  'I can get medical and dental care when I need it.',
  'I know how to make my own medical and dental appointments.',
  "I know when I should go to the emergency room instead of the doctor's office.",
  'I know my family medical history.',
  'I know how to get health insurance when I am older than 18.',
  'I have at least one trusted adult who would visit me if I were in the hospital.',
  'There is at least one adult I trust who would be legally allowed to make medical decisions for me and advocate for me if I was unable to speak for myself.',
  'I know how to get the benefits I am eligible for, such as Social Security, Medicaid, Temporary Assistance for Needy Families (TANF), and Education and Training Vouchers (ETV).',
  'I bathe (wash up) daily.',
  'I brush my teeth daily.',
  'I know how to get myself away from harmful situations.',
  'I have a place to go when I feel unsafe.',
  'I can turn down a sexual advance.',
  'I know ways to protect myself from sexually transmitted diseases (STDs).',
  'I know where to go to get information on sex or pregnancy.',
];

const RELATIONSHIPS: readonly string[] = [
  'I can speak up for myself.',
  'I know how to act in social or professional situations.',
  'I know how to show respect to people with different beliefs, opinions, and cultures.',
  'I can describe my racial and ethnic identity.',
  'I can explain the difference between sexual orientation and gender identity.',
  'I have friends I like to be with who help me feel valued and worthwhile.',
  'I am a part of a family and we care about each other.',
  'I can get in touch with at least one family member when I want to.',
  'I know at least one adult I can depend on when I exit care.',
  'I know an adult who could be a grandparent, aunt or uncle to my children now or my future children.',
  'I know the signs of an abusive relationship.',
  'I know what my legal permanency goal is.',
  'I have information about my family members.',
  'I think about how my choices impact others.',
  'I can deal with anger without hurting others or damaging things.',
  'I show others that I care about them.',
  'My relationships are free from hitting, slapping, shoving, being made fun of, or name calling.',
];

/** The three domains: key (also the score column), heading, step icon, items. */
export const LIFE_SKILLS_DOMAINS = [
  { key: 'dailyLiving', label: 'Daily Living', icon: 'home', items: DAILY_LIVING },
  { key: 'selfCare', label: 'Self Care', icon: 'favorite', items: SELF_CARE },
  {
    key: 'relationships',
    label: 'Relationships and Communication',
    icon: 'people',
    items: RELATIONSHIPS,
  },
] as const;

/** The item field keys of a domain: dailyLiving1 … dailyLiving17. */
export const lifeSkillsItems = (domain: string): string[] => {
  const d = LIFE_SKILLS_DOMAINS.find((x) => x.key === domain);
  return (d?.items ?? []).map((_, i) => `${domain}${i + 1}`);
};

const PROMPT = 'Are the following statements like me';

function domainStep(d: (typeof LIFE_SKILLS_DOMAINS)[number]) {
  const message = `${PROMPT} in ${d.label} is required`;
  return {
    key: d.key,
    label: d.label,
    icon: d.icon,
    fields: [
      say(`${d.key}Prompt`, `${PROMPT} *`),
      ...d.items.map((label, i): FieldDefinition => ({
        key: `${d.key}${i + 1}`,
        label: `${i + 1}. ${label}`,
        type: 'rating',
        scale: { anchors: FIVE },
        required: true,
        requiredMessage: message,
      })),
    ],
  };
}

/** Each item's rating counts towards its domain's average (the answer's own number). */
export const LIFE_SKILLS_POINTS: DecisionTable = {
  key: 'assessment.life-skills-points',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['item', 'answer'],
  outputs: LIFE_SKILLS_DOMAINS.map((d) => d.key),
  rules: [
    ...LIFE_SKILLS_DOMAINS.flatMap((d) =>
      FIVE.map((a) => ({
        id: `${d.key}-${a.value}`,
        when: [{ in: lifeSkillsItems(d.key) }, { eq: String(a.value) }],
        then: Object.fromEntries(LIFE_SKILLS_DOMAINS.map((x) => [x.key, x.key === d.key ? a.value : 0])),
      })),
    ),
    {
      id: 'none',
      when: [{ any: true }, { any: true }],
      then: Object.fromEntries(LIFE_SKILLS_DOMAINS.map((x) => [x.key, 0])),
    },
  ],
};

/** No level: the averages are shown as they are (the video shows no score). */
export const LIFE_SKILLS_LEVEL: DecisionTable = {
  key: 'assessment.life-skills-level',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: LIFE_SKILLS_DOMAINS.map((d) => d.key),
  outputs: ['level'],
  rules: [{ id: 'none', when: LIFE_SKILLS_DOMAINS.map(() => ({ any: true })), then: { level: '' } }],
};

/** 208 A: Life Skills Assessment (`life-skills`). */
export const LIFE_SKILLS: FormDefinition = {
  key: 'assessment.life-skills',
  version: 1,
  stepper: true,
  scoring: {
    points: LIFE_SKILLS_POINTS.key,
    columns: LIFE_SKILLS_DOMAINS.map((d) => ({ key: d.key, label: `${d.label} average`, average: true })),
    items: LIFE_SKILLS_DOMAINS.map((d) => ({ key: `${d.key}Average`, fields: lifeSkillsItems(d.key) })),
    level: LIFE_SKILLS_LEVEL.key,
    fact: 'lifeSkillsLevel',
  },
  sections: [
    {
      key: 'youth',
      label: 'Youth',
      icon: 'person',
      fields: [
        say(
          'about',
          'Life Skills Assessment',
          'For youth aged 14 and over in out-of-home care. The worker enters the answers.',
        ),
        {
          key: 'youthRow',
          label: 'Name',
          type: 'grid',
          addLabel: 'Add the youth',
          minRows: 1,
          requiredMessage: 'Please select Name',
          columns: [
            {
              key: 'person',
              label: 'Name',
              type: 'select',
              optionsFrom: 'case.persons',
              required: true,
              subject: true,
            },
            { key: 'dob', label: 'DOB', type: 'text', fillFrom: { column: 'person', attribute: 'dob' } },
            { key: 'age', label: 'Age', type: 'text', fillFrom: { column: 'person', attribute: 'age' } },
          ],
        },
        {
          key: 'assessedOn',
          label: 'Date',
          type: 'date',
          required: true,
          requiredMessage: 'Please select Date',
        },
      ],
    },
    ...LIFE_SKILLS_DOMAINS.map(domainStep),
    {
      key: 'approval',
      label: 'Sign-off',
      icon: 'verified_user',
      approval: true,
      fields: [
        prefilled('workerName', 'Case Worker Name', 'user.name'),
        prefilled('supervisorName', 'Supervisor Name', 'case.supervisor'),
        { key: 'caseworkerComments', label: 'Caseworker comments', type: 'textarea', maxLength: 4000 },
      ],
    },
  ],
};

/**
 * Increment 208: the ages a youth-only template is for (data, not code). Life skills 14 and over,
 * the supervised independent living application 16–21. Shown on the forms; the server does not
 * yet refuse a youth outside the range (open question in docs/briefs/increment-207-208.md).
 */
export const YOUTH_AGES: DecisionTable = {
  key: 'assessment.youth-ages',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['template'],
  outputs: ['minAge', 'maxAge'],
  rules: [
    { id: 'life-skills', when: [{ eq: 'life-skills' }], then: { minAge: 14, maxAge: null } },
    { id: 'sila', when: [{ eq: 'sila' }], then: { minAge: 16, maxAge: 21 } },
  ],
};
