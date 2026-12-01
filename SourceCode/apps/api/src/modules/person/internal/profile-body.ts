import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const code = z.string().trim().min(1).max(64);
const short = (max: number) => z.string().trim().max(max).nullish();
const whole = (max: number) => z.number().int().min(0).max(max).nullish();

/** The four CJAMS worker-safety questions (worker-safety-question), each answered with a reason. */
export const SAFETY_QUESTIONS = [
  'danger-to-self',
  'mentally-impaired',
  'danger-to-worker',
  'mental-illness-signs',
] as const;
const SafetyAnswer = z.object({ answer: code.nullish(), reason: short(500) }).strict();

/** Coded physical description (increment 149; CJAMS profile left column, video 1 f0012). */
export const PhysicalBody = z
  .object({
    heightFeet: whole(9),
    heightInches: whole(11),
    weightPounds: whole(1500),
    weightOunces: whole(15),
    tattoo: short(300),
    glassesWorn: code.nullish(),
    hairColor: code.nullish(),
    hairTexture: code.nullish(),
    eyeColor: code.nullish(),
    skinTone: code.nullish(),
    physicalBuild: code.nullish(),
    marks: short(300),
  })
  .strict();
export const PHYSICAL_CODES: Record<string, string> = {
  glassesWorn: 'glasses',
  hairColor: 'hair-color',
  hairTexture: 'hair-texture',
  eyeColor: 'eye-color',
  skinTone: 'skin-tone',
  physicalBuild: 'physical-build',
};

/**
 * The whole CJAMS person profile in one save (increment 149; video 1 f0012–f0019, f0087–f0088):
 * PUT /persons/:id/profile, and `profile` on POST /persons when a person is added at intake.
 * Which fields are required depends on `person.profile-rules` (age group and save mode).
 */
export const ProfileBody = z
  .object({
    givenName: z.string().trim().min(1).max(80),
    middleName: short(80),
    familyName: z.string().trim().min(1).max(80),
    namePrefix: code.nullish(),
    nameSuffix: code.nullish(),
    birthDate: isoDate.nullish(),
    birthDateEstimated: z.boolean().optional(),
    deathDate: isoDate.nullish(),
    deathDateEstimated: z.boolean().optional(),
    sex: code.nullish(),
    races: z.array(code).max(10).optional(),
    ethnicity: code.nullish(),
    primaryLanguage: code.nullish(),
    secondaryLanguage: code.nullish(),
    interpreterNeeded: z.boolean().optional(),
    tribalAffiliation: short(120),
    priorAdoption: code.nullish(),
    priorAdoptionOn: isoDate.nullish(),
    priorAdoptionIntercountry: z.boolean().nullish(),
    priorGuardianship: code.nullish(),
    priorGuardianshipOn: isoDate.nullish(),
    motherMarried: code.nullish(),
    icwaInquiry: code.nullish(),
    icwaUnderDefinition: code.nullish(),
    // Increment 179 (CJAMS Person Module r43–r47): the ICWA follow-up questions.
    icwaMembership: code.nullish(),
    icwaTribeName: short(200),
    icwaLegalNotice: code.nullish(),
    icwaNotifiedOn: isoDate.nullish(),
    usCitizen: code.nullish(),
    citizenship: short(80),
    secondaryCitizenship: short(80),
    nationality: short(80),
    religion: short(80),
    occupation: short(120),
    maritalStatus: code.nullish(),
    maritalComment: short(500),
    sexOffenderChecked: z.boolean().optional(),
    judiciaryCaseSearch: z.boolean().optional(),
    safeHavenBaby: z.boolean().optional(),
    birthMatch: z.boolean().optional(),
    substanceExposedNewborn: z.boolean().optional(),
    /** Increment 173 (CJAMS "Select Substance Class"). */
    senSubstanceClass: code.nullish(),
    physical: PhysicalBody.nullish(),
    /** Increment 214 (C-2.1): the current living arrangement (person-living-arrangement) and its description. */
    livingArrangement: code.nullish(),
    livingArrangementDescription: short(500),
    workerSafety: z
      .object(Object.fromEntries(SAFETY_QUESTIONS.map((q) => [q, SafetyAnswer.nullish()])))
      .partial()
      .strict()
      .optional(),
  })
  .strict();
export type ProfileInput = z.infer<typeof ProfileBody>;
export type SafetyInput = { answer?: string | null | undefined; reason?: string | null | undefined };
