import type { FormResponse } from '@ccwis/engine-forms';
import type { CpsAssessmentRecord } from './cps-assessment-types';

/** Increment 201 (A-18): one document of a template's documents checklist. */
export interface RequiredDocumentView {
  document: string;
  label: string;
  /** document-category key: the upload's default category. */
  category: string;
  required: boolean;
}

/**
 * Increment 201 (catalogue v4): what both case pages list per template — offered for the case's
 * program areas (A-3), completed on save (A-4), count and last status (A-2), documents (A-18).
 */
export interface CatalogueFields {
  template: string;
  form: string;
  perChild: boolean;
  dueDays: number;
  /** Increment 154: `legacy` templates are listed without a launch (view only). */
  legacy?: boolean;
  noApproval?: boolean;
  reviewedDate?: boolean;
  group?: string;
  programAreas?: string[];
  offered?: boolean;
  reassessEveryMonths?: number;
  count?: number;
  lastStatus?: string | null;
  documents?: RequiredDocumentView[];
}

/** Increment 96: assessments on a service case and the templates it offers. */
export interface CaseAssessmentsView {
  templates: CatalogueFields[];
  items: ({
    id: string;
    /** Increment 132: the row version, sent as If-Match. */
    version: number;
    template: string;
    childPersonId: string | null;
    result: string | null;
    status: string;
    dueOn: string | null;
    /** Null for a draft (increment 124). */
    submittedAt: string | null;
    decisionNote: string | null;
    formKey?: string | null;
    answers?: FormResponse | null;
    createdAt?: string;
    updatedByName?: string | null;
    /** Increment 201 (A-8, A-18). */
    copiedFrom?: string | null;
    documentIds?: string[];
  } & CpsAssessmentRecord)[];
  /** Increment 124: templates still due on the case (per child when the template is). */
  due?: { template: string; childPersonId: string | null; dueOn: string; reassessment?: boolean }[];
  /** Increment 201: the case's program areas the catalogue was offered for. */
  programAreas?: string[];
  /** Increment 205: the follow-up due items on the case (the form rail's linked follow-ups). */
  followUps?: CaseFollowUp[];
}

/** Increment 205 (A-19): a follow-up due item on a case, raised by an assessment or a person record. */
export interface CaseFollowUp {
  readonly key: string;
  readonly followUp: string;
  readonly label: string;
  /** The assessment template that fulfils it ('' when none is configured). */
  readonly template: string;
  readonly dueAt: string;
  readonly status: 'open' | 'done';
  /** The assessment instance (or person) that raised it. */
  readonly raisedBy: string | null;
}
