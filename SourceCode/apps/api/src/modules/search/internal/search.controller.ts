import { Controller, Get, Inject, Logger, Query } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { capabilitiesOf, PERMISSIONS, RequirePermission, satisfies } from '../../authz/authz.api.js';
import { SUBJECT_ACCESS, type SubjectAccess } from '../../documents/documents.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { SEARCH_ENTITY_TYPES, type SearchHit, type SearchResult } from '../search.api.js';
import { buildQuery } from './search-query.js';
import { SEARCH_STORE, type SearchStore } from './search-store.js';
import { checkKey, checksFor, type HitCheck, type IndexedHit, trimHits } from './search-trimming.js';

/** The sealed read (an adopted child's birth identity and the sealed case; increment 29). */
const SEALED_READ = 'casework.sealed.read';
/** Increment 172: the expunged read (CJAMS special user, "Show Expunged Cases"). */
const EXPUNGED_READ = 'investigation.expunged.read';
/** What the user's permissions let the query include (sealed entries, expunged cases when asked). */
function queryOptions(principal: Principal, askedForExpunged: boolean) {
  const caps = capabilitiesOf(principal.permissions);
  return {
    sealedRead: caps.includes(SEALED_READ),
    showExpunged: askedForExpunged && caps.includes(EXPUNGED_READ),
  };
}

/** Candidates read from the index per round, and at most per request (then `hasMore` stays true). */
const BATCH = 50;
const MAX_CANDIDATES = 1000;

const types = z
  .string()
  .optional()
  .transform((v) => (v ? v.split(',').filter(Boolean) : []))
  .pipe(z.array(z.enum(SEARCH_ENTITY_TYPES)));
const QuerySchema = z.object({
  q: z.string().trim().min(2).max(200),
  /** Increment 164: `type` (one or several, comma separated); `types` is the earlier name. */
  type: types,
  types,
  page: z.coerce.number().int().min(1).max(50).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).optional(),
  /** Before increment 164: the number of hits (now the page size). */
  limit: z.coerce.number().int().min(1).max(50).optional(),
  /** Increment 172: "Show expunged cases" (honoured only with the expunged read). */
  expunged: z.enum(['true', 'false']).optional(),
});

/**
 * Global search (increment 164: one `GET /search?q=&type=&page=`). Tenant-scoped indexes, so one
 * agency never sees another's results; sealed entries are pre-filtered for users without the
 * sealed read; every remaining hit is checked against its record's own read rule (increment 140)
 * and dropped when the user cannot open the record. Ranked candidates are read in batches and
 * trimmed until the requested page is full, so pages hold only records the user may open.
 */
@Controller('search')
export class SearchController {
  private readonly logger = new Logger(SearchController.name);

  constructor(
    private readonly uow: UnitOfWork,
    @Inject(SUBJECT_ACCESS) private readonly access: SubjectAccess,
    @Inject(SEARCH_STORE) private readonly store: SearchStore | null,
  ) {}

  @Get()
  @RequirePermission(PERMISSIONS.searchGlobalRead, 'read')
  async search(
    @Query() query: unknown,
    @CurrentActor() actor: ActorContext,
    @CurrentPrincipal() principal: Principal,
  ): Promise<SearchResult> {
    const input = parseBody(QuerySchema, query);
    const page = input.page;
    const pageSize = input.pageSize ?? input.limit ?? 20;
    const chosen = input.type.length ? input.type : input.types;
    const wanted = chosen.length ? chosen : [...SEARCH_ENTITY_TYPES];
    const empty = { hits: [], page, pageSize, hasMore: false };
    if (!this.store) return { ...empty, available: false };
    const body = buildQuery(input.q, queryOptions(principal, input.expunged === 'true'));
    const need = page * pageSize + 1;
    const visible: SearchHit[] = [];
    let from = 0;
    let exhausted = false;
    try {
      // Increment 181 (1.7): a missing or empty index is no search; the page uses basic search.
      if (!(await this.store.hasEntries(actor.agencyId, wanted))) return { ...empty, available: false };
      while (visible.length < need && from < MAX_CANDIDATES) {
        const found: IndexedHit[] = await this.store.search(actor.agencyId, wanted, body, from, BATCH);
        from += found.length;
        if (found.length < BATCH) exhausted = true;
        const allowed = await this.allowed(actor, principal, checksFor(found));
        visible.push(...trimHits(found, allowed));
        if (exhausted) break;
      }
    } catch (err) {
      this.logger.warn(`Search unavailable: ${err instanceof Error ? err.name : 'unknown'}`);
      return { ...empty, available: false };
    }
    return {
      hits: visible.slice((page - 1) * pageSize, page * pageSize),
      available: true,
      page,
      pageSize,
      hasMore: visible.length > page * pageSize || (!exhausted && from >= MAX_CANDIDATES),
    };
  }

  /** The checks that pass for the user, each evaluated once in one tenant transaction. */
  private allowed(actor: ActorContext, principal: Principal, checks: readonly HitCheck[]) {
    const perms = principal.permissions;
    if (!checks.length) return Promise.resolve(new Set<string>());
    return this.uow.run(actor, async (tx) => {
      const out = new Set<string>();
      for (const check of checks) {
        const ok =
          check.kind === 'permission'
            ? satisfies(perms?.get(check.key), 'read')
            : check.kind === 'document'
              ? await this.access.canReadDocument(tx, check.documentId, perms)
              : await this.access.canRead(tx, check.subjectType, check.subjectId, perms);
        if (ok) out.add(checkKey(check));
      }
      return out;
    });
  }
}
