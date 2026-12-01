import { NotFoundError } from '@ccwis/contracts';
import {
  caseAccessGrant,
  caseMember,
  placement,
  planItem,
  removalEpisode,
  serviceCase,
  servicePlan,
} from '@ccwis/db';
import type { Actor } from '@ccwis/engine-workflow';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gt, inArray, isNull, lt, ne, or } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { INTAKE_READER, type IntakeReader, type OpenServiceCase } from '../../intake/intake.api.js';
import type {
  CaseReadFacts,
  PlacementFact,
  SamplingCase,
  SamplingCriteria,
  RemovalFacts,
  ServiceCaseContext,
  ServiceCaseRef,
  ServiceCases,
} from '../casework.api.js';
import { assistanceFacts, episodeLivingArrangements } from './assistance-facts.js';
import { CaseCounty } from './case-county.js';
import { serviceLogsOf } from './case-closure-extras.js';
import { matchesSampling } from './sampling-criteria.js';
import { hasOpenGrant, loadCase, members } from './casework.store.js';
import { InvestigationLink } from './investigation-link.js';
import { loadRemoval, placements, removals } from './removal.store.js';
import { CaseConnect } from './case-connect.js';
import { ServiceCaseService } from './service-case.service.js';

/** The casework contract for other modules: open a case, and read cases, removals and placements. */
@Injectable()
export class CaseFacts implements ServiceCases {
  constructor(
    private readonly cases: ServiceCaseService,
    private readonly counties: CaseCounty,
    @Inject(INTAKE_READER) private readonly intake: IntakeReader,
    private readonly investigations: InvestigationLink,
    private readonly connections: CaseConnect,
  ) {}

  connectable(tx: Tx, personIds: readonly string[]) {
    return this.connections.connectable(tx, personIds);
  }

  connect(
    tx: Tx,
    caseId: string,
    reportId: string,
    participants: readonly { personId: string; roles: readonly string[] }[],
  ) {
    return this.connections.connect(tx, caseId, reportId, participants);
  }

  async county(tx: Tx, caseId: string): Promise<string | null> {
    return this.counties.of(tx, await loadCase(tx, caseId));
  }

  open(tx: Tx, input: OpenServiceCase): Promise<{ id: string; caseNumber: string }> {
    return this.cases.open(tx, input);
  }

  openWithoutReport(
    tx: Tx,
    input: Omit<OpenServiceCase, 'reportId'>,
  ): Promise<{ id: string; caseNumber: string }> {
    return this.cases.open(tx, { ...input, reportId: null });
  }

  closeWith(tx: Tx, caseId: string, note: string, actor: Actor): Promise<boolean> {
    return this.cases.closeWith(tx, caseId, note, actor);
  }

  async forReport(tx: Tx, reportId: string): Promise<ServiceCaseRef | null> {
    const [row] = await tx.db
      .select({ id: serviceCase.id, caseNumber: serviceCase.caseNumber, status: serviceCase.status })
      .from(serviceCase)
      .where(and(eq(serviceCase.reportId, reportId), ne(serviceCase.status, 'cancelled')))
      .orderBy(desc(serviceCase.openedAt))
      .limit(1);
    // Increment 178: or an existing case the report was connected to (Case Connect).
    return row ?? (await this.connections.connectedTo(tx, reportId));
  }

  async context(tx: Tx, caseId: string): Promise<ServiceCaseContext> {
    const row = await loadCase(tx, caseId);
    const people = await members(tx, caseId);
    return {
      id: row.id,
      caseNumber: row.caseNumber,
      status: row.status,
      familyWorkerId: row.familyWorkerId,
      supervisorId: row.supervisorId,
      members: people.map((p) => ({ personId: p.personId, roles: p.roles })),
      orgUnitId: row.orgUnitId,
      sealed: !!row.sealedAt,
      restricted: row.reportId ? (await this.intake.restricted(tx, [row.reportId])).size > 0 : false,
    };
  }

  async readFacts(tx: Tx, caseIds: readonly string[]): Promise<Map<string, CaseReadFacts>> {
    if (!caseIds.length) return new Map();
    const rows = await tx.db
      .select({
        id: serviceCase.id,
        caseNumber: serviceCase.caseNumber,
        familyWorkerId: serviceCase.familyWorkerId,
        supervisorId: serviceCase.supervisorId,
        orgUnitId: serviceCase.orgUnitId,
        sealedAt: serviceCase.sealedAt,
        reportId: serviceCase.reportId,
      })
      .from(serviceCase)
      .where(inArray(serviceCase.id, [...caseIds]));
    const reports = [...new Set(rows.flatMap((r) => (r.reportId ? [r.reportId] : [])))];
    const restricted = reports.length ? await this.intake.restricted(tx, reports) : new Set<string>();
    return new Map(
      rows.map((r) => [
        r.id,
        {
          id: r.id,
          caseNumber: r.caseNumber,
          familyWorkerId: r.familyWorkerId,
          supervisorId: r.supervisorId,
          orgUnitId: r.orgUnitId,
          sealed: !!r.sealedAt,
          restricted: !!r.reportId && restricted.has(r.reportId),
        },
      ]),
    );
  }

  async casesOfPerson(tx: Tx, personId: string): Promise<string[]> {
    const rows = await tx.db
      .selectDistinct({ caseId: caseMember.caseId })
      .from(caseMember)
      .where(and(eq(caseMember.personId, personId), isNull(caseMember.deletedAt)));
    return rows.map((r) => r.caseId);
  }

  /** Increment 177: the case's removal episodes, oldest first (the court order's Removal Episode). */
  async removalsOfCase(tx: Tx, caseId: string) {
    const rows = await removals(tx, caseId);
    return rows.map((r) => ({
      id: r.id,
      childPersonId: r.childPersonId,
      episodeNo: r.episodeNo,
      removedAt: r.removedAt,
      status: r.status,
    }));
  }

  async removalFacts(tx: Tx, removalId: string): Promise<RemovalFacts> {
    const removal = await loadRemoval(tx, removalId);
    const row = await loadCase(tx, removal.caseId);
    const all = await placements(tx, [removalId]);
    const current = all.find((p) => p.status === 'approved');
    return {
      // Increment 170 (IV-E review periods and placement step): the exit and every placement.
      exitAt: removal.status === 'ended' ? removal.exitAt : null,
      placements: all
        .filter((p) => p.status === 'approved' || p.status === 'ended')
        .map((p) => ({
          providerId: p.providerRefId,
          setting: p.setting,
          status: p.status,
          startAt: p.startAt,
          endAt: p.endAt,
        })),
      livingArrangements: await episodeLivingArrangements(tx, removalId),
      removalId,
      caseId: row.id,
      caseNumber: row.caseNumber,
      supervisorId: row.supervisorId,
      childPersonId: removal.childPersonId,
      removedAt: removal.removedAt,
      manner: removal.manner,
      status: removal.status,
      currentPlacement: current
        ? { providerId: current.providerRefId, setting: current.setting, startAt: current.startAt }
        : null,
    };
  }

  assistanceFacts(tx: Tx, caseId: string, childPersonId: string) {
    return assistanceFacts(tx, caseId, childPersonId);
  }

  async placement(tx: Tx, placementId: string): Promise<PlacementFact> {
    const [row] = await this.placementQuery(tx).where(eq(placement.id, placementId));
    if (!row) throw new NotFoundError('Placement not found');
    return row;
  }

  private placementQuery(tx: Tx) {
    return tx.db
      .select({
        placementId: placement.id,
        removalId: placement.episodeId,
        caseId: placement.caseId,
        childPersonId: removalEpisode.childPersonId,
        providerId: placement.providerRefId,
        setting: placement.setting,
        status: placement.status,
        startAt: placement.startAt,
        endAt: placement.endAt,
      })
      .from(placement)
      .innerJoin(removalEpisode, eq(removalEpisode.id, placement.episodeId));
  }

  async placementsOverlapping(tx: Tx, from: Date, to: Date): Promise<PlacementFact[]> {
    const rows = await tx.db
      .select({
        placementId: placement.id,
        removalId: placement.episodeId,
        caseId: placement.caseId,
        childPersonId: removalEpisode.childPersonId,
        providerId: placement.providerRefId,
        setting: placement.setting,
        status: placement.status,
        startAt: placement.startAt,
        endAt: placement.endAt,
      })
      .from(placement)
      .innerJoin(removalEpisode, eq(removalEpisode.id, placement.episodeId))
      .where(
        and(
          inArray(placement.status, ['approved', 'ended']),
          lt(placement.startAt, to),
          or(isNull(placement.endAt), gt(placement.endAt, from)),
        ),
      );
    return rows;
  }

  async planActions(tx: Tx, caseId: string): Promise<{ id: string; text: string }[]> {
    const [plan] = await tx.db
      .select({ id: servicePlan.id })
      .from(servicePlan)
      .where(and(eq(servicePlan.caseId, caseId), isNull(servicePlan.deletedAt)))
      .orderBy(desc(servicePlan.versionNo))
      .limit(1);
    if (!plan) return [];
    return tx.db
      .select({ id: planItem.id, text: planItem.text })
      .from(planItem)
      .where(and(eq(planItem.planId, plan.id), eq(planItem.kind, 'action'), isNull(planItem.deletedAt)))
      .orderBy(planItem.sortOrder);
  }

  /** Increment 186 (FIN-PA-1): the case's service log entries a purchase can pay for. */
  async serviceLogs(tx: Tx, caseId: string) {
    return (await serviceLogsOf(tx, caseId)).map((l) => ({
      id: l.id,
      service: l.service,
      provider: l.provider,
      plannedStart: l.plannedStart,
      personIds: l.personIds,
      providerId: l.providerId ?? null,
    }));
  }

  async casesForSampling(tx: Tx, criteria: SamplingCriteria): Promise<SamplingCase[]> {
    const rows = await tx.db
      .select({
        id: serviceCase.id,
        caseNumber: serviceCase.caseNumber,
        caseType: serviceCase.caseType,
        status: serviceCase.status,
        programArea: serviceCase.programArea,
        openedAt: serviceCase.openedAt,
        closedAt: serviceCase.closedAt,
        orgUnitId: serviceCase.orgUnitId,
      })
      .from(serviceCase)
      .where(and(isNull(serviceCase.sealedAt), ne(serviceCase.status, 'cancelled')))
      .orderBy(serviceCase.caseNumber);
    return rows
      .filter((r) => matchesSampling(r, criteria))
      .map(({ id, caseNumber, caseType, status, programArea, orgUnitId }) => ({
        id,
        caseNumber,
        caseType,
        status,
        programArea,
        orgUnitId,
      }));
  }

  async grantRead(
    tx: Tx,
    grant: { caseIds: readonly string[]; purpose: string; referenceId: string; capability: string },
  ): Promise<void> {
    for (const caseId of new Set(grant.caseIds))
      await tx.db.insert(caseAccessGrant).values({
        agencyId: tx.actor.agencyId,
        caseId,
        purpose: grant.purpose,
        referenceId: grant.referenceId,
        capability: grant.capability,
        createdBy: tx.actor.userId,
        updatedBy: tx.actor.userId,
      });
  }

  hasReadGrant(tx: Tx, caseId: string, capabilities: readonly string[]): Promise<boolean> {
    return hasOpenGrant(tx, caseId, capabilities);
  }

  async isInvestigationReader(tx: Tx, caseId: string, userId: string): Promise<boolean> {
    const row = await loadCase(tx, caseId);
    if (!row.reportId) return false;
    return (await this.investigations.openInvestigationWorkers(tx, row.reportId)).includes(userId);
  }

  async revokeReads(tx: Tx, referenceId: string): Promise<void> {
    await tx.db
      .update(caseAccessGrant)
      .set({ revokedAt: tx.now, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(caseAccessGrant.referenceId, referenceId), isNull(caseAccessGrant.revokedAt)));
  }
}
