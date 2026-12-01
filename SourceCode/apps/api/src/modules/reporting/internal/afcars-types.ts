/** A federal response option for a product code, from `reporting.afcars-mapping`; null when unmapped. */
export type AfcarsMapper = (
  element: string,
  code: string,
) => { value: string; fosterFamilyHome: string } | null;

/** A data quality error on one element of a record (45 CFR 1355.46(b)). */
export interface ElementError {
  readonly element: string;
  readonly kind: 'missing' | 'invalid' | 'inconsistent' | 'tardy';
  readonly message: string;
}
