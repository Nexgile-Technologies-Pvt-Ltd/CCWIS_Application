import type { CaseConnectResult, CaseConnectStatus } from './case-connect-types';
import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import type {
  CaseContactsView,
  CaseProgramView,
  PermanencyPlanView,
  Provider,
  SafeCarePlanView,
  ServiceCaseRow,
  ServiceCaseView,
} from './casework-types';
import type { AdoptionView } from './adoption-types';
import type { AssignOptionsView, PersonSummary, StaffRef } from './common-types';
import type {
  PersonMergeRow,
  PersonProfile,
  ProgramAssignment,
  ProgramAssignmentSettings,
} from './person-types';

export type * from './casework-types';
export type * from './common-types';
export type * from './person-types';
export type * from './person-card-types';
import type { OutOfHomeHistory, PersonsSection, ProgramHistoryRow } from './person-card-types';
export type * from './eligibility-types';
export type * from './finance-types';
export type * from './adoption-types';
import type { PaymentRunRow, PaymentRunView, ValidationRow } from './finance-types';
import type { IveRow, IveView } from './eligibility-types';

export type * from './cps-types';
export type * from './assessment-context-types';
import type { AssessmentContextView } from './assessment-context-types';
export type * from './queue-types';
export type * from './workload-types';
import type { TeamWorkload, WorkerWorkload } from './workload-types';
import type {
  PersonMatch,
  Screening,
  ReportView,
  ReportRow,
  CaseRow,
  RetentionRow,
  CaseView,
  ChangeEntry,
  CodeValue,
} from './cps-types';
import type { ApprovalRow, GlobalSearchResult, QueueView } from './queue-types';

/** Typed client for the CPS-IR endpoints. Commands send the version they were based on (If-Match). */
@Injectable({ providedIn: 'root' })
export class CcwisApi {
  private readonly http = inject(HttpClient);
  private readonly base = environment.apiBase;
  private readonly codeCache = new Map<string, Promise<CodeValue[]>>();

  private get<T>(path: string): Promise<T> {
    return firstValueFrom(this.http.get<T>(`${this.base}${path}`));
  }
  /** Increment 142 (F4 phase 2): every PUT sends If-Match with the version the user read. */
  private put<T = unknown>(path: string, body: unknown, version: number): Promise<T> {
    const headers = { 'If-Match': String(version) };
    return firstValueFrom(this.http.put<T>(`${this.base}${path}`, body, { headers }));
  }

  private post<T>(path: string, body: unknown, version?: number): Promise<T> {
    const headers = version === undefined ? undefined : { 'If-Match': String(version) };
    return firstValueFrom(this.http.post<T>(`${this.base}${path}`, body ?? {}, headers ? { headers } : {}));
  }

  codes(table: string): Promise<CodeValue[]> {
    let cached = this.codeCache.get(table);
    if (!cached) {
      cached = this.get<CodeValue[]>(`/config/code-tables/${table}/values`).catch((err) => {
        this.codeCache.delete(table);
        throw err;
      });
      this.codeCache.set(table, cached);
    }
    return cached;
  }

  queue = () => this.get<QueueView>('/work/queue');
  approvals = () => this.get<ApprovalRow[]>('/work/approvals');
  /** Increment 94: decided approvals of the last 90 days. */
  approvalHistory = () => this.get<ApprovalRow[]>('/work/approvals/history');
  decideApproval = (a: Pick<ApprovalRow, 'id' | 'version'>, decision: 'approve' | 'return', note?: string) =>
    this.post(`/work/approvals/${a.id}/decide`, { decision, note }, a.version);
  /** Increment 165: the supervisor workload view and its drill-down. */
  workload = (unitId?: string) =>
    this.get<TeamWorkload>(`/work/workload${unitId ? `?unit=${encodeURIComponent(unitId)}` : ''}`);
  workerWorkload = (userId: string) => this.get<WorkerWorkload>(`/work/workload/${userId}`);
  users = (capability: string) => this.get<StaffRef[]>(`/users?capability=${capability}`);
  /** Increment 145 (CJAMS Assign Case after approval): the dialog's people and program, then the team. */
  assignOptions = (kind: 'investigation' | 'service', id: string) =>
    this.get<AssignOptionsView>(
      `/${kind === 'service' ? 'casework' : 'investigation'}/cases/${id}/assign-options`,
    );
  assignTeam = (kind: 'investigation' | 'service', id: string, body: Record<string, unknown>) =>
    this.post(`/${kind === 'service' ? 'casework' : 'investigation'}/cases/${id}/assign-team`, body);

  searchPersons = (q: {
    givenName: string;
    familyName: string;
    birthDate?: string;
    identifierType?: string;
    identifierValue?: string;
  }) =>
    this.get<PersonMatch[]>(
      `/persons/search?${new URLSearchParams(Object.entries(q).filter(([, v]) => v) as [string, string][])}`,
    );
  /**
   * Increment 157 (CJAMS SEARCH): global search; available false when the search index is not set up.
   * Increment 164: one entity type (or all) and a 1-based page of 20.
   */
  globalSearch = (q: string, type = '', page = 1, expunged = false) =>
    this.get<GlobalSearchResult>(
      `/search?${new URLSearchParams({
        q,
        ...(type ? { type } : {}),
        page: String(page),
        pageSize: '20',
        // Increment 172: "Show expunged cases" (the server honours it only with the expunged read).
        ...(expunged ? { expunged: 'true' } : {}),
      })}`,
    );
  createPerson = (p: Record<string, unknown>) => this.post<PersonSummary>('/persons', p);

  reports = (scope: 'mine' | 'pending' | 'recent') => this.get<ReportRow[]>(`/intake/reports?scope=${scope}`);
  report = (id: string) => this.get<ReportView>(`/intake/reports/${id}`);
  /** Increment 173 (CJAMS ROA CPS tab): CPS intakes whose number starts with what was typed. */
  cpsIds = (q: string) =>
    this.get<{ cpsId: string; receivedAt: string; caseOpened: boolean }[]>(
      `/intake/cps-ids?${new URLSearchParams({ q })}`,
    );
  createReport = (channel: string, purpose = 'cps') =>
    this.post<{ id: string }>('/intake/reports', { channel, purpose });
  setHeadOfHousehold = (id: string, participantId: string | null, version: number) =>
    this.put<ReportView>(`/intake/reports/${id}/head-of-household`, { participantId }, version);
  /** CPS-005: the roles of a person already on the report (several allowed). */
  setParticipantRoles = (id: string, participantId: string, roles: string[], version: number) =>
    this.put<ReportView>(`/intake/reports/${id}/participants/${participantId}/roles`, { roles }, version);
  /** Increment 143 (CJAMS Person Role*): in-household or other. */
  setPersonRole = (id: string, participantId: string, personRole: string, version: number) =>
    this.put<ReportView>(
      `/intake/reports/${id}/participants/${participantId}/person-role`,
      { personRole },
      version,
    );
  saveReportSdm = (id: string, answers: import('@ccwis/engine-forms').FormResponse, version: number) =>
    this.put<ReportView>(`/intake/reports/${id}/sdm`, { answers }, version);
  saveReportDetails = (id: string, answers: import('@ccwis/engine-forms').FormResponse, version: number) =>
    this.put<ReportView>(`/intake/reports/${id}/details`, { answers }, version);
  updateReport = (r: ReportView, patch: Record<string, unknown>) =>
    firstValueFrom(
      this.http.patch<ReportView>(`${this.base}/intake/reports/${r.id}`, patch, {
        headers: { 'If-Match': String(r.version) },
      }),
    );
  /** CPS-040: delete a draft intake (the worker whose draft it is; If-Match). */
  deleteReport = (r: Pick<ReportView, 'id' | 'version'>) =>
    firstValueFrom(
      this.http.delete(`${this.base}/intake/reports/${r.id}`, { headers: { 'If-Match': String(r.version) } }),
    );
  addParticipant = (id: string, body: Record<string, unknown>) =>
    this.post(`/intake/reports/${id}/participants`, body);
  removeParticipant = (id: string, participantId: string) =>
    this.post(`/intake/reports/${id}/participants/${participantId}/remove`, {});
  addAllegation = (id: string, body: Record<string, unknown>) =>
    this.post(`/intake/reports/${id}/allegations`, body);
  removeAllegation = (id: string, allegationId: string) =>
    this.post(`/intake/reports/${id}/allegations/${allegationId}/remove`, {});
  screening = (id: string) => this.get<Screening>(`/intake/reports/${id}/screening`);
  submitReport = (
    r: ReportView,
    delayReason?: string,
    supervisorId?: string,
    recommendation?: { code: string; note?: string },
    /** Increment 148 (CJAMS Decision tab): the worker's status and recommendation per sub-type. */
    decision?: { workerStatus?: string; intakeRecommendations?: Record<string, string> },
  ) =>
    this.post(
      `/intake/reports/${r.id}/transitions/submit`,
      { delayReason, supervisorId, recommendation, ...decision },
      r.version,
    );
  /** Increment 84: caseworkers and supervisors a CPS case can be assigned to. */
  /** Increment 106 (CJAMS assign modal "case load"): caseload is the person's open CPS cases. */
  assignees = () =>
    this.get<{ id: string; displayName: string; role: string; caseload?: number; unit?: string | null }[]>(
      '/investigation/cases/assignees',
    );
  /** Increment 106: family workers with their open service cases, fewest first. */
  caseworkAssignees = () =>
    this.get<{ id: string; displayName: string; caseload: number; unit?: string | null }[]>(
      '/casework/assignees',
    );
  reassignCase = (id: string, workerId: string, note: string) =>
    this.post(`/investigation/cases/${id}/reassign`, { workerId, note });
  decideReport = (r: ReportView, body: Record<string, unknown>) =>
    this.post<{ investigationId: string | null; serviceCaseId: string | null }>(
      `/intake/reports/${r.id}/decision`,
      body,
      r.version,
    );
  overrideReport = (r: ReportView, body: Record<string, unknown>) =>
    this.post(`/intake/reports/${r.id}/override`, body, r.version);
  /** Increment 100 (CJAMS Navigate to Narrative): narrative correction and the direct screen-in. */
  overrideReportPost = (r: ReportView, path: 'narrative' | 'screen-in', body: Record<string, unknown>) =>
    this.post(`/intake/reports/${r.id}/override/${path}`, body, r.version);

  /** Increment 191: `expunged` is "Show expunged cases" (honoured only with the expunged read). */
  cases = (scope: 'mine' | 'team' | 'appeals' | 'appealable', expunged = false) =>
    this.get<CaseRow[]>(`/investigation/cases?scope=${scope}${expunged ? '&expunged=true' : ''}`);
  case = (id: string) => this.get<CaseView>(`/investigation/cases/${id}`);
  /** Increment 178 (Case Connect): the family's open service cases a CPS case can connect to. */
  connectableCases = (id: string) =>
    this.get<{ id: string; caseNumber: string; status: string }[]>(
      `/investigation/cases/${id}/connectable-cases`,
    );
  form = (key: string) =>
    this.get<{ definition: import('@ccwis/engine-forms').FormDefinition; version: number }>(
      `/work/forms/${key}`,
    );
  /** Increment 89: the investigation's detail for an allegation (CJAMS maltreatment allegation). */
  /** Increment 90: PUT on a CPS case (finding elements, explanations). */
  putCase = (id: string, path: string, body: unknown, version: number) =>
    this.put(`/investigation/cases/${id}/${path}`, body, version);
  saveAllegationDetail = (id: string, allegationId: string, body: unknown, version: number) =>
    this.put(`/investigation/cases/${id}/allegations/${allegationId}/detail`, body, version);
  /** Increment 153: an allegation's HISTORY (CJAMS). */
  allegationHistory = (id: string, allegationId: string) =>
    this.get<ChangeEntry[]>(`/investigation/cases/${id}/allegations/${allegationId}/history`);
  caseCommand = <T = unknown>(id: string, path: string, body: unknown = {}) =>
    this.post<T>(`/investigation/cases/${id}/${path}`, body);
  /** Increment 147: delete a draft on a CPS case (If-Match). */
  deleteCaseItem = (id: string, path: string, version: number) =>
    firstValueFrom(
      this.http.delete(`${this.base}/investigation/cases/${id}/${path}`, {
        headers: { 'If-Match': String(version) },
      }),
    );
  serviceCases = (scope: 'mine' | 'to-be-assigned' | 'team') =>
    this.get<ServiceCaseRow[]>(`/casework/cases?scope=${scope}`);
  serviceCase = (id: string) => this.get<ServiceCaseView>(`/casework/cases/${id}`);
  /** Increment 204: the assessment pre-fill data of a service case (`service`) or a CPS case (`cps`). */
  assessmentContext = (kind: 'service' | 'cps', id: string) =>
    this.get<AssessmentContextView>(
      `/${kind === 'service' ? 'casework' : 'investigation'}/cases/${id}/assessment-context`,
    );
  casework = <T = unknown>(path: string, body: unknown = {}) => this.post<T>(`/casework/${path}`, body);
  /** Increment 98: POST and GET under /intake (quick persons, contacts, history clearance). */
  intakePost = <T = unknown>(path: string, body: unknown = {}, version?: number) =>
    this.post<T>(`/intake/${path}`, body, version);
  intakeGet = <T = unknown>(path: string) => this.get<T>(`/intake/${path}`);
  /** Increment 104: a POST under the API root (shared panels on several case types). */
  postPath = <T = unknown>(path: string, body: unknown = {}) => this.post<T>(`/${path}`, body);
  /** Increment 150: PUT and GET under the API root (contact notes on both case types). */
  putPath = <T = unknown>(path: string, body: unknown, version: number) =>
    this.put<T>(`/${path}`, body, version);
  getPath = <T>(path: string) => this.get<T>(`/${path}`);
  caseworkGet = <T>(path: string) => this.get<T>(`/casework/${path}`);
  caseworkPut = (path: string, body: unknown, version: number) =>
    this.put(`/casework/${path}`, body, version);
  /** Increment 201: delete a draft on a service case (If-Match). */
  caseworkDelete = (path: string, version: number) =>
    firstValueFrom(
      this.http.delete(`${this.base}/casework/${path}`, { headers: { 'If-Match': String(version) } }),
    );
  personProfile = (id: string) => this.get<PersonProfile>(`/persons/${id}/profile`);
  /** Increment 158 (F5): duplicates, merge history, merge (or request one) and unmerge. */
  personDuplicates = (id: string) => this.get<PersonMatch[]>(`/persons/${id}/duplicates`);
  personMerges = (id: string) => this.get<PersonMergeRow[]>(`/persons/${id}/merges`);
  mergePersons = (body: { survivorId: string; mergedId: string; reason: string }) =>
    this.post<{ id: string; status: string }>('/persons/merges', body);
  requestPersonMerge = (body: {
    survivorId: string;
    mergedId: string;
    reason: string;
    supervisorId?: string;
  }) => this.post<{ id: string; status: string }>('/persons/merge-requests', body);
  unmergePersons = (m: Pick<PersonMergeRow, 'id' | 'version'>, reason: string) =>
    this.post<{ id: string; status: string }>(`/persons/merges/${m.id}/unmerge`, { reason }, m.version);
  programAssignments = (recordType: string, recordId: string) =>
    this.get<ProgramAssignment[]>(
      `/person/program-assignments?recordType=${encodeURIComponent(recordType)}&recordId=${encodeURIComponent(recordId)}`,
    );
  /** Increment 143: Program Sub Area lists per Program Area and the collateral roles. */
  programAssignmentSettings = () =>
    this.get<ProgramAssignmentSettings>('/person/program-assignments/settings');
  addProgramAssignment = (body: unknown) => this.post('/person/program-assignments', body);
  moveProgramAssignment = (id: string, body: unknown) =>
    this.post(`/person/program-assignments/${id}/move`, body);
  endProgramAssignment = (id: string, body: unknown) =>
    this.post(`/person/program-assignments/${id}/end`, body);
  /** Increment 213 (C-1.1–C-1.3): the persons section of a CPS case or a service case, and the pop-ups. */
  personsSection = (kind: 'investigation' | 'casework', caseId: string) =>
    this.get<PersonsSection>(`/${kind}/cases/${caseId}/persons-section`);
  programHistory = (personId: string) =>
    this.get<ProgramHistoryRow[]>(`/persons/${personId}/program-history`);
  outOfHomeHistory = (personId: string) =>
    this.get<OutOfHomeHistory>(`/casework/persons/${personId}/out-of-home-history`);
  /** Increment 149: the whole CJAMS profile in one save, and the rules behind its required questions. */
  savePersonProfile = (id: string, version: number, body: unknown) =>
    this.put<{ id: string; version: number }>(`/persons/${id}/profile`, body, version);
  /** Increment 214 (Q10): link an uploaded `person-photo` document as the photo, or clear it (If-Match). */
  setPersonPhoto = (id: string, version: number, documentId: string) =>
    this.put<{ version: number }>(`/persons/${id}/photo`, { documentId }, version);
  removePersonPhoto = (id: string, version: number) =>
    firstValueFrom(
      this.http.delete<{ version: number }>(`${this.base}/persons/${id}/photo`, {
        headers: { 'If-Match': String(version) },
      }),
    );
  private rulesCache: Promise<import('./person-types').ProfileRules> | null = null;
  profileRules(): Promise<import('./person-types').ProfileRules> {
    this.rulesCache ??= this.get<import('./person-types').ProfileRules>('/person/profile-rules').catch(
      (err) => {
        this.rulesCache = null;
        throw err;
      },
    );
    return this.rulesCache;
  }
  /** Increment 149: code values a table no longer offers, so stored values still read as words. */
  retiredCodes = (table: string) =>
    this.get<{ key: string; label: string }[]>(`/config/code-tables/${table}/retired`);
  /** Increment 115: the person's profile records (CJAMS Living arrangement, Employment, Military, Life skills, NYTD). */
  personRecords = (id: string) => this.get<import('./person-types').RecordsView>(`/persons/${id}/records`);
  personPost = <T = { id: string }>(id: string, path: string, body: unknown = {}) =>
    this.post<T>(`/persons/${id}/${path}`, body);
  personPut = (id: string, path: string, body: unknown, version: number) =>
    this.put(`/persons/${id}/${path}`, body, version);
  permanency = (caseId: string) => this.get<PermanencyPlanView[]>(`/casework/cases/${caseId}/permanency`);
  adoptions = (caseId: string) => this.get<AdoptionView[]>(`/casework/cases/${caseId}/adoptions`);
  caseProgram = (caseId: string) => this.get<CaseProgramView>(`/casework/cases/${caseId}/program`);
  caseContacts = (caseId: string) => this.get<CaseContactsView>(`/casework/cases/${caseId}/contacts`);
  safeCarePlans = (caseId: string) =>
    this.get<SafeCarePlanView[]>(`/casework/cases/${caseId}/safe-care-plans`);
  /** Increment 188 (IVE-FC-4): the dashboard search fields go with the scope. */
  iveList = (scope: string, search: Partial<Record<string, string>> = {}) => {
    const q = new URLSearchParams({ scope });
    for (const [k, v] of Object.entries(search)) if (v?.trim()) q.set(k, v.trim());
    return this.get<IveRow[]>(`/eligibility/determinations?${q.toString()}`);
  };
  /** Increment 188: the IV-E Approvals tab, Foster Care History, Disposition and worksheets. */
  iveGet = <T>(path: string) => this.get<T>(`/eligibility/${path}`);
  ive = (id: string) => this.get<IveView>(`/eligibility/determinations/${id}`);
  ivePost = (path: string, body: unknown = {}) => this.post(`/eligibility/determinations/${path}`, body);
  ivePut = (path: string, body: unknown, version: number) =>
    this.put(`/eligibility/determinations/${path}`, body, version);
  /** Increment 171: IV-E adoption and guardianship assistance. */
  assistanceList = (program: string) =>
    this.get<import('./assistance-types').AssistanceRow[]>(`/eligibility/assistance?program=${program}`);
  assistance = (id: string) =>
    this.get<import('./assistance-types').AssistanceView>(`/eligibility/assistance/${id}`);
  assistancePost = (path: string, body: unknown = {}) => this.post(`/eligibility/assistance${path}`, body);
  /** Increment 183: the case worker's ACA send page context. */
  acaContext = (caseId: string, childPersonId: string) =>
    this.get<import('./assistance-types').AcaContext>(
      `/eligibility/assistance/aca-context?caseId=${caseId}&childPersonId=${childPersonId}`,
    );
  assistancePut = (path: string, body: unknown, version: number) =>
    this.put(`/eligibility/assistance${path}`, body, version);
  /** Increment 170: the household filled from the case and the person Finance records. */
  iveHouseholdPrefill = (id: string) =>
    this.get<import('./eligibility-types').Household>(`/eligibility/determinations/${id}/household/prefill`);
  validations = (month: string, scope: 'mine' | 'all') =>
    this.get<ValidationRow[]>(`/finance/validations?month=${month}&scope=${scope}`);
  paymentRuns = () => this.get<PaymentRunRow[]>('/finance/runs');
  paymentRun = (id: string) => this.get<PaymentRunView>(`/finance/runs/${id}`);
  financePost = (path: string, body: unknown = {}) => this.post(`/finance/${path}`, body);
  /** Increment 273 (ADP4-39): the case's guardianship and adoption subsidy payments. */
  caseSubsidyPayments = (caseId: string) =>
    this.get<import('./finance-types').CaseSubsidyPayments>(`/finance/cases/${caseId}/subsidy-payments`);
  financeGet = <T>(path: string) => this.get<T>(`/finance/${path}`);
  reportingGet = <T>(path: string) => this.get<T>(`/reporting/${path}`);
  /** Increment 163: QA review commands name the review version (If-Match). */
  reportingPost = (path: string, body: unknown = {}, version?: number) =>
    this.post(`/reporting/${path}`, body, version);
  reportingPut = (path: string, body: unknown, version: number) =>
    this.put(`/reporting/${path}`, body, version);
  financePut = (path: string, body: unknown, version: number) => this.put(`/finance/${path}`, body, version);
  icwa = (childId: string) => this.get<import('./icwa-types').IcwaView>(`/icwa/children/${childId}`);
  icwaGet = <T>(path: string) => this.get<T>(`/icwa/${path}`);
  icwaPost = (path: string, body: unknown) => this.post(`/icwa/${path}`, body);
  icwaPut = (path: string, body: unknown, version: number) => this.put(`/icwa/${path}`, body, version);
  icpcGet = <T>(path: string) => this.get<T>(`/icpc/${path}`);
  /** Increment 70: documents and e-signature. */
  documentsGet = <T>(path: string) => this.get<T>(`/documents${path.startsWith('?') ? '' : '/'}${path}`);
  documentsPost = (path: string, body: unknown = {}, version?: number) =>
    this.post(`/documents/${path}`, body, version);
  /** Increment 161: index fields (If-Match) and the audited delete (If-Match, reason). */
  documentsPut = (path: string, body: unknown, version: number) =>
    this.put(`/documents/${path}`, body, version);
  documentsDelete = (id: string, reason: string, version: number) =>
    firstValueFrom(
      this.http.delete(`${this.base}/documents/${id}`, {
        headers: { 'If-Match': String(version) },
        body: { reason },
      }),
    );
  esignGet = <T>(path: string) => this.get<T>(`/esign/${path}`);
  esignPost = (path: string, body: unknown = {}) => this.post(`/esign/${path}`, body);
  icpcPost = (path: string, body: unknown = {}) => this.post(`/icpc/${path}`, body);
  icpcPut = (path: string, body: unknown, version: number) => this.put(`/icpc/${path}`, body, version);
  court = <T>(caseId: string) => this.get<T>(`/court/cases/${caseId}`);
  courtPost = (path: string, body: unknown) => this.post(`/court/${path}`, body);
  /** Increment 267 (ADP1-24): a court read by path (the TPR detail pre-fill). */
  courtGet = <T>(path: string) => this.get<T>(`/court/${path}`);
  /** Increment 177: a change to a court record (If-Match). */
  courtPut = (path: string, body: unknown, version: number) => this.put(`/court/${path}`, body, version);
  providers = () => this.get<Provider[]>('/provider/providers');
  expungementReview = () => this.get<RetentionRow[]>('/investigation/expungement-review');
  saveSummary = (id: string, answers: import('@ccwis/engine-forms').FormResponse, version: number) =>
    this.put(`/investigation/cases/${id}/summary`, { answers }, version);
  /** Increment 225 (OOH-D-1, 2, 5): the Case Connect dialog's facts and the supervisor's decision. */
  caseConnectStatus = (id: string) => this.get<CaseConnectStatus>(`/investigation/cases/${id}/case-connect`);
  caseConnect = (id: string, requestId: string, body: { existingCaseId: string | null; note?: string }) =>
    this.post<CaseConnectResult>(`/investigation/cases/${id}/requests/${requestId}/connect`, body);
  /** Increment 227 (OOH-D-12): delete a court record (soft delete with the reason; If-Match). */
  courtDelete = (path: string, reason: string, version: number) =>
    firstValueFrom(
      this.http.delete(`${this.base}/court/${path}`, {
        headers: { 'If-Match': String(version) },
        body: { reason },
      }),
    );
  /** Increment 230 (OOH-D-46): + Add hospitalization (a health record with structured details). */
  addHospitalization = (personId: string, hospitalization: import('./person-types').HospitalizationDetails) =>
    this.personPost(personId, 'sections/health', { type: 'hospitalization', details: { hospitalization } });
  /** Increment 233: the out-of-home checklists of a service case's children in care (or one child). */
  oohRequirements = (caseId: string, childId?: string) =>
    this.get<import('./ooh-types').OohRequirementsView>(
      `/casework/cases/${caseId}/out-of-home/requirements${childId ? `?childId=${encodeURIComponent(childId)}` : ''}`,
    );
  /** Increment 233: the out-of-home right rail: checklists, KPIs, timeline and next steps (244 draws it). */
  oohSummary = (caseId: string) =>
    this.get<import('./ooh-types').OohSummaryView>(`/casework/cases/${caseId}/out-of-home/summary`);
  /** Increment 234 (OOH-25): the parents offered the auxiliary program after a removal is approved. */
  removalParentPrograms = (caseId: string) =>
    this.get<import('./person-types').ParentProgramPrompt[]>(
      `/casework/cases/${caseId}/removal-parent-programs`,
    );
  /** Increment 231 (OOH-D-32): the approval trail of one placement or living arrangement. */
  approvalTrail = (subjectType: string, subjectId: string) =>
    this.get<import('./approval-trail-types').ApprovalTrailRow[]>(
      `/approvals/subjects/${encodeURIComponent(subjectType)}/${encodeURIComponent(subjectId)}/trail`,
    );
  /** Increment 239 (OOH-45, OOH-46): the case plan versions, time frames, sub-tabs and questions. */
  casePlans = (caseId: string) =>
    this.get<import('./case-plan-types').CasePlansView>(`/casework/cases/${caseId}/case-plans`);
}

export type * from './case-connect-types';
/** Increment 233: the out-of-home requirements and summary types. */
export type * from './ooh-types';

/** Increment 239: the case plan types. */
export type * from './case-plan-types';
