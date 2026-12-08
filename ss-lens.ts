/**
 * Read-only access to the jsonl-lens session corpus (copied from arra-oracle-v3 43983c53: src/sessions/lens.ts).
 *
 * The corpus (`all.db`, about 2.7 GB) is produced by the `jsonl-lens` maw plugin via `just export-turso`. We attach it
 * read-only and never write: it is a rebuildable export, it stays out of oracle.db (and out of the indexer's backup),
 * and absence is normal. Every entry point degrades to `available: false` with a reason rather than throwing.
 *
 * The file is the plugin's own, not a core table, so it is opened here and not through `host.db`.
 */
import { Database } from 'bun:sqlite';
import { existsSync } from 'node:fs';

export const DEFAULT_LENS_PATH = '/opt/data/.lens/all.db';

/** Conversation turns. Excludes `tool`, which is 50.5% of rows but 69% of the text. */
export const CONVERSATION_WHO = ['human', 'assistant', 'thinking'] as const;

export interface LensStatus {
  available: boolean;
  path: string;
  reason?: string;
  sessions?: number;
  beats?: number;
}

let cached: { db: Database; path: string } | null = null;

/** ORACLE_LENS_DB (as in core) wins, then the plugin setting `lensDb`, then the default. */
export function lensPath(config?: Record<string, unknown>): string {
  const env = process.env.ORACLE_LENS_DB?.trim();
  if (env) return env;
  const set = typeof config?.lensDb === 'string' ? config.lensDb.trim() : '';
  return set || DEFAULT_LENS_PATH;
}

/** Open the corpus read-only, memoised. Null when unavailable: a missing export is an ordinary state. */
export function openLens(path: string): Database | null {
  if (cached && cached.path === path) return cached.db;
  if (cached) { try { cached.db.close(); } catch { /* ignore */ } cached = null; }
  if (!existsSync(path)) return null;
  try {
    const db = new Database(path, { readonly: true });
    db.exec('PRAGMA busy_timeout = 5000');
    // Cheap proof the file is a lens export and not merely present.
    db.query('SELECT 1 FROM sessions LIMIT 1').get();
    cached = { db, path };
    return db;
  } catch {
    return null;
  }
}

export function lensStatus(path: string): LensStatus {
  if (!existsSync(path)) {
    return { available: false, path, reason: `No session corpus at ${path}. Produce one with \`just export-turso\` in jsonl-lens, or set ORACLE_LENS_DB.` };
  }
  const db = openLens(path);
  if (!db) {
    return { available: false, path, reason: `${path} exists but is not a readable lens export (missing 'sessions' table or locked).` };
  }
  try {
    const s = db.query('SELECT COUNT(*) AS n FROM sessions').get() as { n: number };
    const b = db.query('SELECT COUNT(*) AS n FROM beats').get() as { n: number };
    return { available: true, path, sessions: s.n, beats: b.n };
  } catch (error) {
    return { available: false, path, reason: error instanceof Error ? error.message : String(error) };
  }
}

/** Test seam: drops the memoised handle so a test can point the corpus elsewhere. */
export function resetLens(): void {
  if (cached) { try { cached.db.close(); } catch { /* ignore */ } }
  cached = null;
}
