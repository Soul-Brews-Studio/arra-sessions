/**
 * Writing a session summary (core: src/routes/sessions/store.ts, `persistSessionSummary`).
 *
 * Core's version wrote four stores by hand (the document row, `oracle_fts`, entity links, the pointer index). This
 * one writes none of them: it calls `host.documents.learn`, the same tool behind `oracle_learn`, so the document is
 * indexed the way every learning is and the plugin holds no copy of core's write path (never raw SQL on a core table).
 *
 * The identity is core's own. `learn` takes `{ id, sourceFile, createdBy }` (sdk 0.2.3) and writes under the active
 * tenant, so a summary is `session-summary_<session>` (`session-summary_<tenant>_<session>` under a tenant) in
 * `ψ/memory/session-summaries/[<tenant>/]<session>.md` with `created_by = 'session_summary'`, and the 201 body and the
 * tool answer carry those, as they did in core.
 *
 * What `learn` still does differently from core's summary (each pinned in arra's tests/plugins/sdk/learn-summary-differences.test.ts
 * and listed in README.md): the file footer is `*Added via Oracle Learn*`; the FTS row holds the body, not the frontmatter;
 * the vector is embedded (or queued); `project` is taken from the repo root when it sits in a ghq tree; the learn log, the
 * entity links and the pointer index are not written (their backfill workers fill them in).
 */
import type { SessionsHost } from './ss-host.ts';
import { MAX_SUMMARY_CHARS, safeSegment } from './ss-model.ts';
import { summaryRows, sessionKey } from './ss-summaries.ts';

export type PersistedSummary = { ok: true; source_file: string; learning_id: string; tenant_id: string };

const SUMMARY_ROOT = 'ψ/memory/session-summaries';
const DEFAULT_TENANT = 'default';

function cleanSummary(summary: string): string {
  const trimmed = summary.trim();
  if (!trimmed) throw new Error('Invalid summary');
  if (trimmed.length > MAX_SUMMARY_CHARS) throw new Error('Summary too long');
  return trimmed;
}

/** Core's `summaryIdentity`: the default tenant keeps the bare names, any other tenant gets its own folder and id segment. */
export function summaryIdentity(safeSession: string, tenantId: string): { id: string; sourceFile: string } {
  if (tenantId === DEFAULT_TENANT) return { id: `session-summary_${safeSession}`, sourceFile: `${SUMMARY_ROOT}/${safeSession}.md` };
  const tenantSegment = safeSegment(tenantId, 80) || DEFAULT_TENANT;
  return { id: `session-summary_${tenantSegment}_${safeSession}`, sourceFile: `${SUMMARY_ROOT}/${tenantSegment}/${safeSession}.md` };
}

/**
 * Throws the same messages core's store threw ('Invalid session id', 'Invalid summary', 'Summary too long',
 * 'File already exists: <session>.md'); the route and the tool turn them into 400 and 409 as before.
 */
export async function persistSessionSummary(host: SessionsHost, sessionId: string, summary: string, oracle?: string): Promise<PersistedSummary> {
  const tenantId = host.tenant.id();
  const safeSession = safeSegment(sessionId, 120);
  if (!safeSession) throw new Error('Invalid session id');
  const identity = summaryIdentity(safeSession, tenantId);
  const pattern = cleanSummary(summary);
  const cleanOracle = oracle?.trim();
  const concepts = ['session-summary', `session-${safeSession}`];
  if (cleanOracle) {
    const safeOracle = safeSegment(cleanOracle, 80);
    if (safeOracle) concepts.push(`oracle-${safeOracle}`);
  }
  // One summary per session and tenant; replacing one is a supersession, not an overwrite. This also sees a summary an
  // older plugin wrote as `learning_<date>_<slug>` (found by its concepts); `learn` itself refuses a taken id or file.
  if (summaryRows(host, true).some((row) => sessionKey(row) === safeSession)) throw new Error(`File already exists: ${safeSession}.md`);

  const learned = await host.documents.learn({
    pattern, source: cleanOracle ? `session-summary from ${cleanOracle}` : 'session-summary', concepts,
    id: identity.id, sourceFile: identity.sourceFile, createdBy: 'session_summary',
  }) as { id?: string };
  if (!learned?.id) throw new Error('Could not persist session summary');
  return { ok: true, source_file: identity.sourceFile, learning_id: learned.id, tenant_id: tenantId };
}
