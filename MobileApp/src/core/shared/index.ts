/**
 * The one entry point for CCWIS's shared TypeScript packages (Project Documentation §6.3; rule 4 of
 * §18). The packages are read from ../SourceCode/packages/<name>/src and never changed.
 */
export {
  DomainError,
  ValidationError,
  UnauthenticatedError,
  InvalidTransitionError,
  ConcurrencyConflictError,
  ForbiddenError,
  NotFoundError,
  HTTP_STATUS_BY_CATEGORY,
  type ErrorCategory,
  type ErrorDetail,
  type ErrorResponse,
} from '@ccwis/contracts';
export { evaluate, type DecisionTable, type DecisionResult, type Scalar } from '@ccwis/engine-rules';
export {
  validateResponse,
  isVisible,
  formProgress,
  missingRequired,
  summarise,
  scoreForm,
  normaliseResponse,
  codeTables,
  subjectIds,
} from '@ccwis/engine-forms';
export type {
  FormDefinition,
  FormResponse,
  FieldDefinition,
  SectionDefinition,
  FieldValue,
} from '@ccwis/engine-forms';
