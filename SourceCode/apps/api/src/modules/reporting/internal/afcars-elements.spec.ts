import { describe, expect, it } from 'vitest';
import { deriveAfcarsRecord } from './afcars-derive.js';
import { at, child, ctx, episode } from './afcars.fixture.js';

/** AFCARS elements added in increments 34–36: removal facts, ICWA, health and education. */
describe('deriveAfcarsRecord: later elements', () => {
  it('environment, trafficking, location and transfer agency, with what is missing reported', () => {
    const complete = deriveAfcarsRecord(
      child({
        episodes: [
          episode({
            traffickingInCare: 'yes',
            traffickingInCareReportDates: ['2026-06-02'],
            placements: [
              {
                setting: 'group-home-staff',
                providerId: 'SYN-PRV-2',
                startAt: at('2026-05-01'),
                endAt: at('2026-07-01'),
                location: 'out-of-state',
                jurisdiction: 'SYN State',
              },
            ],
            livingArrangements: [{ type: 'runaway', startAt: at('2026-07-01'), endAt: at('2026-07-03') }],
            exitAt: at('2026-08-01'),
            exitRecordedAt: at('2026-08-01'),
            exitReason: 'transfer',
            exitTransferAgency: 'juvenile-justice',
          }),
        ],
      }),
      ctx,
    );
    expect(complete.errors).toEqual([]);
    expect(complete.elements).toMatchObject({
      d: [
        {
          d3: 'Parent household',
          d5: { victim: 'no', reported: null },
          d6: { victim: 'yes', reported: 'yes', dates: ['2026-06-02'] },
        },
      ],
      e: [
        { e5: 'Out-of-state or out-of-tribal service area', e6: 'SYN State' },
        { e3: 'Runaway', e5: 'Runaway or whereabouts unknown', e6: null },
      ],
      g: [{ g3: 'Transfer to another agency', g4: 'Juvenile justice agency' }],
    });
    const blank = deriveAfcarsRecord(
      child({
        episodes: [
          episode({
            environmentAtRemoval: null,
            traffickingBefore: null,
            traffickingInCare: null,
            placements: [{ ...episode().placements[0]!, location: null }],
            exitAt: at('2026-08-01'),
            exitRecordedAt: at('2026-08-01'),
            exitReason: 'transfer',
          }),
        ],
      }),
      ctx,
    );
    expect(blank.errors.map((e) => `${e.element}:${e.kind}`)).toEqual([
      'd.3:missing',
      'd.5:missing',
      'd.6:missing',
      'e.5:missing',
      'g.4:missing',
    ]);
    expect(blank.elements['d']).toMatchObject([{ d3: null, d5: { victim: null }, d6: { victim: null } }]);
  });

  it('ICWA (b)(3)–(b)(6): from the inquiry, affiliations, determination and notices', () => {
    const icwa = (over: object) => child({ icwa: { ...child().icwa!, ...over } }).icwa!;
    const at = (over: object) => deriveAfcarsRecord(child({ icwa: icwa(over) }), ctx);
    // An inquiry found no reason to know: ICWA does not apply.
    expect(at({}).elements).toMatchObject({
      'b.3': 'yes',
      'b.4': { member: 'no', tribes: [] },
      'b.5': { applies: 'no', notifiedOn: null },
      'b.6': null,
    });
    // Reason to know, no determination yet: unknown.
    expect(
      at({ reasonToKnow: true, affiliations: [{ tribe: 'syn-tribe-a', status: 'claimed' }] }).elements,
    ).toMatchObject({
      'b.4': { member: 'unknown' },
      'b.5': { applies: 'unknown' },
    });
    // A member, ICWA confirmed, notice sent.
    expect(
      at({
        reasonToKnow: true,
        affiliations: [{ tribe: 'syn-tribe-a', status: 'member' }],
        tribesNamed: ['syn-tribe-b'],
        determination: { applies: true, determinedOn: '2026-06-01' },
        noticeSent: true,
      }).elements,
    ).toMatchObject({
      'b.4': { member: 'yes', tribes: ['syn-tribe-a', 'syn-tribe-b'] },
      'b.5': { applies: 'yes', notifiedOn: '2026-06-01' },
      'b.6': 'yes',
    });
    // No inquiry at all: (b)(3) is no and membership and application are missing, not guessed.
    const none = deriveAfcarsRecord(child({ icwa: undefined }), ctx);
    expect(none.elements).toMatchObject({ 'b.3': 'no', 'b.4': { member: null }, 'b.5': { applies: null } });
    expect(none.errors.map((e) => `${e.element}:${e.kind}`)).toEqual(['b.4:missing', 'b.5:missing']);
  });

  it('health, education, pregnancy, parenting and prior permanency (b)(9)–(b)(16)', () => {
    const base = child().wellbeing!;
    const ok = deriveAfcarsRecord(child(), ctx);
    expect(ok.elements).toMatchObject({
      'b.9': 'yes',
      'b.10': { status: 'Exam or assessment conducted and none of the conditions apply', conditions: null },
      'b.11': 'Elementary',
      'b.12': '2',
      'b.13': { pregnant: 'no', parenting: 'no', placedTogether: 'not applicable' },
      'b.14': 'no',
      'b.15': { answer: 'no', month: null, intercountry: null },
      'b.16': { answer: 'no', month: null },
    });
    const rich = deriveAfcarsRecord(
      child({
        placedWithChildren: true,
        wellbeing: {
          ...base,
          health: [
            ...base.health,
            { type: 'condition', afcarsCondition: 'adhd', fromOn: '2025-01-01', toOn: null },
            { type: 'condition', afcarsCondition: 'visual', fromOn: '2024-01-01', toOn: '2025-06-01' },
            { type: 'pregnancy', afcarsCondition: null, fromOn: '2026-08-01', toOn: null },
          ],
          education: [
            { enrollment: 'secondary', level: 'grade-10', iep: true, fromOn: '2026-01-01', toOn: null },
          ],
          childIds: ['SYN-P9'],
          priorAdoption: 'yes',
          priorAdoptionOn: '2018-04-12',
          priorAdoptionIntercountry: false,
        },
      }),
      ctx,
    );
    expect(rich.errors).toEqual([]);
    expect(rich.elements).toMatchObject({
      'b.10': {
        status: 'Child has a diagnosed condition',
        conditions: {
          'Attention deficit hyperactivity disorder': 'Existing condition',
          'Visual impairment and blindness': 'Previous condition',
          'Autism spectrum disorder': 'Does not apply',
        },
      },
      'b.11': 'Secondary',
      'b.13': { pregnant: 'yes', parenting: 'yes', placedTogether: 'yes' },
      'b.14': 'yes',
      'b.15': { answer: 'yes', month: '2018-04', intercountry: 'no' },
    });
    // Increment 155: CJAMS "Special Education?" answers (b)(14); the older IEP flag is the fallback.
    const special = (specialEducation: string, iep: boolean) =>
      deriveAfcarsRecord(
        child({
          wellbeing: {
            ...base,
            education: [
              {
                enrollment: 'elementary',
                level: 'grade-2',
                iep,
                specialEducation,
                fromOn: '2026-01-01',
                toOn: null,
              },
            ],
          },
        }),
        ctx,
      ).elements['b.14'];
    expect(special('yes', false)).toBe('yes');
    expect(special('no', true)).toBe('no');
    const blank = deriveAfcarsRecord(
      child({
        wellbeing: { ...base, health: [], education: [], priorAdoption: null, priorGuardianship: 'yes' },
      }),
      ctx,
    );
    expect(blank.elements).toMatchObject({
      'b.9': 'no',
      'b.10': { status: 'No exam or assessment conducted' },
      'b.11': null,
      'b.14': null,
    });
    expect(blank.errors.map((e) => `${e.element}:${e.kind}`)).toEqual([
      'b.14:missing',
      'b.11:missing',
      'b.12:missing',
      'b.15:missing',
      'b.16:missing',
    ]);
  });

  it('parents (c)(1)–(c)(5): birth years, tribal membership and how rights ended', () => {
    const base = child().parentFacts!;
    expect(deriveAfcarsRecord(child(), ctx).elements).toMatchObject({
      'c.1': '1990',
      'c.2': '1988',
      'c.3': 'yes',
      'c.4': 'unknown',
      'c.5': [
        { answer: 'Not applicable', petitionOn: null, on: null },
        { answer: 'Not applicable', petitionOn: null, on: null },
      ],
    });
    const ended = deriveAfcarsRecord(
      child({
        parentFacts: {
          ...base,
          rights: [
            { parentPersonId: 'SYN-P3', status: 'relinquished', effectiveOn: '2026-07-01' },
            { parentPersonId: 'SYN-P2', status: 'terminated', effectiveOn: '2026-08-15' },
          ],
          petitions: ['2026-06-01'],
        },
      }),
      ctx,
    );
    expect(ended.elements['c.5']).toEqual([
      { answer: 'Voluntary', petitionOn: '2026-06-01', on: '2026-07-01' },
      { answer: 'Involuntary', petitionOn: '2026-06-01', on: '2026-08-15' },
    ]);
    // One parent: (c)(2) is not applicable and there is no father for (c)(4).
    const one = deriveAfcarsRecord(child({ parentFacts: { ...base, parents: [base.parents[1]!] } }), ctx);
    expect(one.elements).toMatchObject({ 'c.1': '1990', 'c.2': 'not applicable', 'c.4': 'unknown' });
    expect(one.errors.map((e) => `${e.element}:${e.kind}`)).toEqual([]);
    // An abandoned child with no parent known.
    const abandoned = deriveAfcarsRecord(
      child({ parentFacts: { ...base, parents: [] }, episodes: [episode({ reasons: ['abandonment'] })] }),
      ctx,
    );
    expect(abandoned.elements).toMatchObject({ 'c.1': 'abandoned', 'c.2': 'abandoned' });
  });

  it('exit to adoption (h): family facts, agreement type and siblings in the home', () => {
    const adopted = (permanencyExit: object | undefined) =>
      deriveAfcarsRecord(
        child({
          episodes: [
            episode({ exitAt: at('2026-08-01'), exitRecordedAt: at('2026-08-01'), exitReason: 'adoption' }),
          ],
          ...(permanencyExit ? { permanencyExit: permanencyExit as never } : {}),
        }),
        ctx,
      );
    const full = adopted({
      adoption: { maritalStatus: 'married-couple', relationship: ['foster-parent'], jurisdiction: 'intra' },
      agreements: [{ program: 'adoption', agreementType: 'state-adoption' }],
      siblings: { total: 2, together: 1 },
    });
    expect(full.permanencyExit).toBe(true);
    expect(full.errors).toEqual([]);
    expect(full.elements).toMatchObject({
      'h.1': 'Married couple',
      'h.2': { 'Foster parent(s)': 'applies', 'Relative(s)': 'does not apply' },
      'h.13': 'Intrajurisdictional adoption or guardianship',
      'h.14': 'State/tribal adoption assistance agreement',
      'h.15': 1,
    });
    // Increment 272 (ADR-014): a title IV-E agreement type is reported as title IV-E; a guardianship
    // agreement does not answer for an adoption; an agreement without a type is an error.
    const ive = adopted({
      adoption: { maritalStatus: 'married-couple', relationship: ['foster-parent'], jurisdiction: 'intra' },
      agreements: [
        { program: 'guardianship', agreementType: 'state-guardianship' },
        { program: 'adoption', agreementType: 'title-iv-e-adoption-medicaid-only' },
      ],
      siblings: { total: 0, together: 0 },
    });
    expect(ive.elements['h.14']).toBe('Adoption-title IV-E agreement Medicaid only');
    const untyped = adopted({
      adoption: { maritalStatus: 'married-couple', relationship: ['foster-parent'], jurisdiction: 'intra' },
      agreements: [{ program: 'adoption', agreementType: null }],
      siblings: { total: 0, together: 0 },
    });
    expect(untyped.elements['h.14']).toBeNull();
    expect(untyped.errors.map((e) => e.element)).toEqual(['h.14']);
    const bare = adopted(undefined);
    expect(bare.elements).toMatchObject({ 'h.14': 'No agreement', 'h.15': 'not applicable' });
    expect(bare.errors.map((e) => e.element)).toEqual(['h.2', 'h.1', 'h.13']);
    // A child still in care has no section (h).
    const inCare = deriveAfcarsRecord(child(), ctx);
    expect(inCare.permanencyExit).toBe(false);
    expect(inCare.elements['h.1']).toBeUndefined();
  });
});
