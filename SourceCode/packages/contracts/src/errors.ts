/**
 * Typed domain errors with a stable `code` (engineering-standard §3, §4).
 * HTTP mapping happens in one filter in the API; never return success on failure (PR4).
 */
export type ErrorCategory =
  'validation' | 'unauthenticated' | 'forbidden' | 'not-found' | 'conflict' | 'rule' | 'internal';

export interface ErrorDetail {
  readonly field?: string;
  readonly code: string;
  readonly message: string;
}

export abstract class DomainError extends Error {
  abstract readonly code: string;
  abstract readonly category: ErrorCategory;
  readonly details: readonly ErrorDetail[];

  constructor(message: string, details: readonly ErrorDetail[] = []) {
    super(message);
    this.name = new.target.name;
    this.details = details;
  }
}

export class ValidationError extends DomainError {
  readonly code = 'VALIDATION_FAILED';
  readonly category = 'validation';
}

export class UnauthenticatedError extends DomainError {
  readonly code = 'UNAUTHENTICATED';
  readonly category = 'unauthenticated';
}

export class ForbiddenError extends DomainError {
  readonly code = 'FORBIDDEN';
  readonly category = 'forbidden';
}

export class NotFoundError extends DomainError {
  readonly code = 'NOT_FOUND';
  readonly category = 'not-found';
}

export class ConcurrencyConflictError extends DomainError {
  readonly code = 'VERSION_CONFLICT';
  readonly category = 'conflict';
}

export class InvalidTransitionError extends DomainError {
  readonly code = 'INVALID_TRANSITION';
  readonly category = 'rule';
}

/** HTTP status for each category; used only by the API's exception filter. */
export const HTTP_STATUS_BY_CATEGORY: Readonly<Record<ErrorCategory, number>> = {
  validation: 422,
  unauthenticated: 401,
  forbidden: 403,
  'not-found': 404,
  conflict: 409,
  rule: 422,
  internal: 500,
};

/** Error response body (§4): `{code, message, details[], correlationId}`. */
export interface ErrorResponse {
  readonly code: string;
  readonly message: string;
  readonly details: readonly ErrorDetail[];
  readonly correlationId: string;
}
