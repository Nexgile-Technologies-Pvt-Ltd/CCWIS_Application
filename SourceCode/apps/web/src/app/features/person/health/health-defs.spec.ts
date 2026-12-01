import { HEALTH_SUBSECTIONS, healthTypeFor } from '@ccwis/contracts';
import { describe, expect, it } from 'vitest';
import type { PersonProfile, ProfileSection, SectionItem } from '../../../core/api/person-types';
import { healthAlerts } from '../profile-menu';
import {
  ageOn,
  cell,
  examsPastDue,
  HEALTH_MENU,
  healthRows,
  inRange,
  matches,
  missingConsent,
} from './health-defs';

const item = (over: Record<string, unknown>): SectionItem =>
  ({
    id: String(over['id'] ?? 'SYN-1'),
    version: 1,
    description: '',
    fromOn: null,
    toOn: null,
    ...over,
  }) as SectionItem;
const section = (...items: SectionItem[]): ProfileSection => ({ restricted: false, items });
const def = (kind: string) => HEALTH_SUBSECTIONS.find((d) => d.kind === kind)!;
const label = (_t: string, k: string) => `L:${k}`;

describe('Health sub-sections (video 10, B9)', () => {
  it('the sub-menu lists B9 in order, every item with a sprite icon', () => {
    expect(HEALTH_MENU.map((m) => m.label)).toEqual([
      'Person Health Summary',
      'Examination',
      'Birth/Neonatal Information',
      'Reproductive Health',
      'Hospitalization',
      'Immunization',
      'Behavioral Health/Substance Use',
      'Disabilities/Special Needs',
      'Family History',
      'Feeding Information',
      'Insurance Information',
      'Conditions/Disorders',
      'Medication Including Psychotropic',
      'Provider Information',
      'Mobility/Speech',
      'Sleeping',
      'Elimination',
      'Health Passport',
    ]);
    expect(HEALTH_MENU.every((m) => !!m.icon)).toBe(true);
  });

  it('the grids have exactly the B9 columns', () => {
    const cols = (k: string) => def(k).columns.map((c) => c.header);
    expect(cols('examination')).toEqual([
      'NATURE OF EXAM',
      'APPOINTMENT DATE',
      'NEXT APPOINTMENT DATE',
      'SPECIALTY EXAM',
      'PROVIDER INFO',
    ]);
    expect(cols('behavioral')).toEqual(['BEHAVIORAL HEALTH', 'TOBACCO', 'DRUG', 'ALCOHOL USE']);
    expect(cols('familyHistory')).toEqual(['NAME', 'HEALTH PROBLEM', 'DEATH CAUSE']);
    expect(cols('feeding')).toEqual(['INFO PROVIDED BY', 'FEEDING POSITION', 'DIET TYPE', 'EATER TYPE']);
    expect(cols('conditions')).toEqual(['MEDICAL CONDITION', 'BEGIN', 'END']);
    expect(cols('medication')).toEqual([
      'MEDICATION NAME',
      'DOSAGE',
      'FREQUENCY',
      'DATE PRESCRIBED',
      'STARTED',
      'DISCONTINUED',
    ]);
    expect(cols('provider')).toEqual(['PCP', 'NAME', 'SPECIALTY', 'PHONE', 'EMAIL']);
    // Every column names a field of its sub-section (or a worked-out value).
    for (const d of HEALTH_SUBSECTIONS)
      for (const c of d.columns)
        expect(['updatedAt', 'ageAt', ...d.fields.map((f) => f.key)]).toContain(c.field);
  });

  it('rows: conditions split by the AFCARS category (242 writes disabilities); values from columns and details', () => {
    const s = section(
      item({ id: 'SYN-D', type: 'condition', afcarsCondition: 'adhd', fromOn: '2026-01-02' }),
      item({
        id: 'SYN-C',
        type: 'condition',
        afcarsCondition: null,
        description: 'Asthma',
        fromOn: '2025-01-01',
      }),
      item({
        id: 'SYN-E',
        type: 'assessment',
        fromOn: '2026-10-01',
        provider: 'SYN Clinic',
        details: { examination: { natureOfExam: 'dental' } },
      }),
    );
    expect(healthRows(def('disabilities'), s).map((r) => r.id)).toEqual(['SYN-D']);
    const conditions = healthRows(def('conditions'), s);
    expect(conditions.map((r) => r.id)).toEqual(['SYN-C']);
    // An older generic record shows its description in the first column.
    expect(cell(def('conditions'), conditions[0]!, 'medicalCondition', label, null)).toBe('Asthma');
    const exam = healthRows(def('examination'), s)[0]!;
    expect(exam.values).toMatchObject({
      natureOfExam: 'dental',
      appointmentOn: '2026-10-01',
      providerInfo: 'SYN Clinic',
    });
    expect(cell(def('examination'), exam, 'natureOfExam', label, null)).toBe('L:dental');
    expect(cell(def('examination'), exam, 'appointmentOn', label, null)).toBe('10/01/2026');
    expect(healthRows(def('examination'), { restricted: true, items: [] })).toEqual([]);
  });

  it('reproductive health saves as a pregnancy when currently pregnant (AFCARS reads it)', () => {
    expect(healthTypeFor(def('reproductive'), { currentlyPregnant: 'yes' })).toBe('pregnancy');
    expect(healthTypeFor(def('reproductive'), { currentlyPregnant: 'no' })).toBe('reproductive-health');
  });

  it('age at vaccination, the date range and the search', () => {
    expect(ageOn('2024-03-10', '2026-05-09')).toBe('2 years 1 month');
    expect(ageOn('2026-01-01', '2026-06-01')).toBe('5 months');
    expect(inRange({ fromOn: '2026-01-01', toOn: null }, '2026-02-01', '')).toBe(true);
    expect(inRange({ fromOn: '2026-01-01', toOn: '2026-01-15' }, '2026-02-01', '')).toBe(false);
    expect(inRange({ fromOn: '2026-03-01', toOn: null }, '', '2026-02-01')).toBe(false);
    expect(matches(['Dental exam', 'SYN Clinic'], 'clinic')).toBe(true);
    expect(matches(['Dental exam'], 'vision')).toBe(false);
  });

  it('rail alerts: psychotropic consent missing, an exam past its next appointment', () => {
    const s = section(
      item({
        id: 'SYN-M',
        type: 'medication',
        psychotropic: true,
        details: { medication: { medicationName: 'X' } },
      }),
      item({
        id: 'SYN-X',
        type: 'assessment',
        fromOn: '2026-01-05',
        details: { examination: { natureOfExam: 'dental', nextAppointmentOn: '2026-07-05' } },
      }),
    );
    expect(missingConsent(s)).toBe(1);
    expect(examsPastDue(s, '2026-11-06').map((r) => r.id)).toEqual(['SYN-X']);
    expect(examsPastDue(s, '2026-07-01')).toEqual([]);
    const p = { sections: { health: s } } as unknown as PersonProfile;
    expect(healthAlerts(p, '2026-11-06').map((a) => a.title)).toEqual([
      'Psychotropic consent missing',
      'Exam overdue',
    ]);
    expect(
      healthAlerts({ sections: { health: { restricted: true, items: [] } } } as unknown as PersonProfile),
    ).toEqual([]);
  });
});
