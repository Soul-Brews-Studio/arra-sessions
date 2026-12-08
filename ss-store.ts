/**
 * Writing a session summary (core: src/routes/sessions/store.ts, `persistSessionSummary`).
 *
 * Core's version wrote four stores by hand (the document row, `oracle_fts`, entity links, the pointer index). This
 * one writes none of them: it calls `host.documents.learn`, the same tool behind `oracle_learn`, so the document is
 * indexed the way every learning is and the plugin holds no copy of core's write path (never raw SQL on a core table).
 *
 * What `learn` cannot do yet, and PHASE-B.md lists as the blocker: it picks the id (`learning_<date>_<slug>`), the
 * file (`ψ/memory/learnings/`), `created_by` (`oracle_learn`) and it does not set `tenant_id`. Core's summary had
 * the id `session-summary_<session>`, the file `ψ/memory/session-summaries/<session>.md` and
 * `created_by = 'session_summary'`. The plugin keeps the identity in the concepts (`session-summary`,
 * `session-<session>`) and in the `source:` line, and ss-summaries.ts finds both kinds of row.
 */
import type { SessionsHost } from './ss-host.ts';
import { MAX_SUMMARY_CHARS, safeSegment } from './ss-model.ts';
import { summaryRows, sessionKey } from './ss-summaries.ts';

export type PersistedSummary = { ok: true; source_file: string; learning_id: string; tenant_id: string };

function cleanSummary(summary: string): string {
  const trimmed = summary.trim();
  if (!trimmed) throw new Error('Invalid summary');
  if (trimmed.length > MAX_SUMMARY_CHARS) throw new Error('Summary too long');
  return trimmed;
}

/**
 * Throws the same messages core's store threw ('Invalid session id', 'Invalid summary', 'Summary too long',
 * 'File already exists: <session>.md'); the route and the tool turn them into 400 and 409 as before.
 */
export async function persistSessionSummary(host: SessionsHost, sessionId: string, summary: string, oracle?: string): Promise<PersistedSummary> {
  const safeSession = safeSegment(sessionId, 120);
  if (!safeSession) throw new Error('Invalid session id');
  const pattern = cleanSummary(summary);
  const cleanOracle = oracle?.trim();
  const concepts = ['session-summary', `session-${safeSession}`];
  if (cleanOracle) {
    const safeOracle = safeSegment(cleanOracle, 80);
    if (safeOracle) concepts.push(`oracle-${safeOracle}`);
  }
  // One summary per session and tenant; replacing one is a supersession, not an overwrite.
  if (summaryRows(host, true).some((row) => sessionKey(row) === safeSession)) throw new Error(`File already exists: ${safeSession}.md`);

  const learned = await host.documents.learn({ pattern, source: cleanOracle ? `session-summary from ${cleanOracle}` : 'session-summary', concepts }) as { id?: string; file?: string };
  if (!learned?.id) throw new Error('Could not persist session summary');
  return { ok: true, source_file: learned.file ?? '', learning_id: learned.id, tenant_id: host.tenant.id() };
}
