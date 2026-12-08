/**
 * Which sessions have been summarised, by whom, and what superseded what (core: src/routes/sessions/summaries.ts).
 *
 * A summary is an ordinary `oracle_documents` row, so supersession, tenancy and FTS already apply to it. This file
 * only READS that table, through `host.db` (read-only without a write grant) and `host.documents.get`; it never
 * names a path on disk. Two kinds of row count as a summary:
 *
 *  - `created_by = 'session_summary'`: written by core before the move (id `session-summary_<session>`, or with a
 *    tenant `session-summary_<tenant>_<session>`), found by the trailing session segment so a tenant prefix cannot
 *    hide a row;
 *  - a document this plugin wrote through `host.documents.learn` (see ss-store.ts): it carries the concepts
 *    `session-summary` and `session-<session>`.
 *
 * The author is a claim, not an identity: it comes from the document's `source: session-summary from <oracle>` line,
 * and a summary written without an oracle reports `null`, never "unknown".
 */
import type { SessionsHost } from './ss-host.ts';
import { safeSegment } from './ss-model.ts';

export interface SummaryState {
  sessionId: string;
  documentId: string;
  sourceFile: string;
  author: string | null;
  createdAt: number;
  superseded: boolean;
  supersededBy: string | null;
  supersededAt: number | null;
  supersededReason: string | null;
}

export interface SummaryRow {
  id: string;
  source_file: string | null;
  created_at: number | null;
  created_by: string | null;
  concepts: string | null;
  tenant_id: string | null;
  superseded_by: string | null;
  superseded_at: number | null;
  superseded_reason: string | null;
}

const COLUMNS = 'd.id, d.source_file, d.created_at, d.created_by, d.concepts, d.tenant_id, d.superseded_by, d.superseded_at, d.superseded_reason';
const WHERE = `(d.created_by = 'session_summary' OR d.concepts LIKE '%"session-summary"%')`;

/** `source: session-summary from claude-opus-5` gives `claude-opus-5`; absent gives null. */
export function authorFromContent(content: string): string | null {
  const match = content.match(/^\s*(?:\*\*Source\*\*:|source:)\s*session-summary(?:\s+from\s+(.+))?\s*$/im);
  const claimed = match?.[1]?.trim();
  return claimed && claimed.length > 0 ? claimed : null;
}

/** The session segment a row answers for, or null when it is no summary. */
export function sessionKey(row: SummaryRow): string | null {
  if (row.created_by === 'session_summary') return row.id.replace(/^session-summary_/, '').split('_').pop() || null;
  try {
    const concepts = JSON.parse(row.concepts ?? '[]') as unknown;
    if (!Array.isArray(concepts) || !concepts.includes('session-summary')) return null;
    const own = concepts.find((c): c is string => typeof c === 'string' && c.startsWith('session-') && c !== 'session-summary');
    return own ? own.slice('session-'.length) : null;
  } catch { return null; }
}

/** Summary rows, oldest first so a newer one for the same session wins. `scoped` limits them to the active tenant. */
export function summaryRows(host: SessionsHost, scoped = false): SummaryRow[] {
  const tenant = scoped ? host.tenant.where('d') : { clause: '', params: [] as string[] };
  return host.db.all<SummaryRow>(
    `SELECT ${COLUMNS} FROM oracle_documents d WHERE ${WHERE} ${tenant.clause} ORDER BY d.created_at, d.id`,
    tenant.params,
  );
}

/** The stored document text, '' when it cannot be read (a missing file is not an error here). */
export async function readContent(host: SessionsHost, id: string): Promise<string> {
  try {
    const doc = await host.documents.get(id) as { content?: unknown };
    return typeof doc?.content === 'string' ? doc.content : '';
  } catch { return ''; }
}

function toState(sessionId: string, row: SummaryRow, content: string): SummaryState {
  return {
    sessionId,
    documentId: row.id,
    sourceFile: row.source_file ?? '',
    author: authorFromContent(content),
    createdAt: row.created_at ?? 0,
    superseded: Boolean(row.superseded_by),
    supersededBy: row.superseded_by ?? null,
    supersededAt: row.superseded_at ?? null,
    supersededReason: row.superseded_reason ?? null,
  };
}

async function rowsFor(host: SessionsHost, sessionIds: string[]): Promise<Map<string, SummaryRow>> {
  const byTail = new Map<string, SummaryRow>();
  if (sessionIds.length === 0) return new Map();
  for (const row of summaryRows(host)) {
    const tail = sessionKey(row);
    if (tail) byTail.set(tail, row);
  }
  const out = new Map<string, SummaryRow>();
  for (const sessionId of sessionIds) {
    const row = byTail.get(safeSegment(sessionId, 120));
    if (row) out.set(sessionId, row);
  }
  return out;
}

/** Summary state for the given sessions. A session with no summary is simply absent from the map. */
export async function summaryStates(host: SessionsHost, sessionIds: string[]): Promise<Map<string, SummaryState>> {
  const out = new Map<string, SummaryState>();
  for (const [sessionId, row] of await rowsFor(host, sessionIds)) {
    out.set(sessionId, toState(sessionId, row, await readContent(host, row.id)));
  }
  return out;
}

/**
 * The prose a person came to read, without the storage wrapper: frontmatter, the `# H1` that is the summary's own
 * first line cut mid-sentence, and the footer. `text` is for display, `content` is the document as stored.
 */
export function summaryProse(content: string): string {
  const withoutFrontmatter = content.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
  const withoutFooter = withoutFrontmatter.replace(/\r?\n---\r?\n\*[^\n]*\*\s*$/, '');
  const withoutHeading = withoutFooter.replace(/^\s*#\s+[^\n]*\r?\n+/, '');
  return withoutHeading.trim();
}

/** One session's summary, with the text, for the detail view. */
export async function summaryDetail(host: SessionsHost, sessionId: string): Promise<(SummaryState & { content: string; text: string }) | null> {
  const row = (await rowsFor(host, [sessionId])).get(sessionId);
  if (!row) return null;
  const content = await readContent(host, row.id);
  return { ...toState(sessionId, row, content), content, text: summaryProse(content) };
}
