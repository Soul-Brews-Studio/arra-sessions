// The fixed data every parity test starts from: a small lens corpus and three summary documents as core wrote them
// (created_by 'session_summary', ψ/memory/session-summaries/). Static on purpose: the recorder (scripts/record-golden.ts)
// and the tests read the same bytes, so a golden never depends on the clock or on core's markdown builder.
import { Database } from 'bun:sqlite';

export const SESSIONS = [
  { id: 's-alpha', project: 'Soul-Brews-Studio/arra-oracle-v3', path: '/x/a.jsonl', size: 10, created: '2026-12-01T10:00:00.000Z', modified: '2026-12-03T09:30:00.000Z' },
  { id: 's-beta', project: 'Soul-Brews-Studio/maw-js', path: '/x/b.jsonl', size: 20, created: '2026-12-02T08:00:00.000Z', modified: '2026-12-02T09:00:00.000Z' },
  { id: 's-gamma', project: 'Soul-Brews-Studio/arra-oracle-v3', path: '/x/c.jsonl', size: 30, created: '2026-11-30T08:00:00.000Z', modified: '2026-11-30T09:00:00.000Z' },
];

const LONG = 'long '.repeat(200); // 1,000 chars: the snippet is cut at 600
export const BEATS: Array<[string, number, string, string, string]> = [
  ['s-alpha', 1, '2026-12-01T10:00:01.000Z', 'human', 'why does db:push fail on file_path?'],
  ['s-alpha', 2, '2026-12-01T10:00:09.000Z', 'assistant', 'drizzle skips IF NOT EXISTS for indexes, so db:push fails'],
  ['s-alpha', 3, '2026-12-01T10:00:10.000Z', 'thinking', 'check the 100% case and the under_score case'],
  ['s-alpha', 4, '2026-12-01T10:00:11.000Z', 'tool', '{"cmd":"bun db:push --file_path=x"}'],
  ['s-alpha', 5, '2026-12-01T10:01:00.000Z', 'assistant', LONG],
  ['s-beta', 1, '2026-12-02T08:00:01.000Z', 'human', 'สรุปการประชุมเรื่อง supersede ให้หน่อย'],
  ['s-beta', 2, '2026-12-02T08:00:05.000Z', 'assistant', 'supersede keeps the old document readable'],
  ['s-gamma', 1, '2026-11-30T08:00:01.000Z', 'human', 'hello gamma'],
];

export function makeLens(path: string): void {
  const db = new Database(path, { create: true });
  db.exec(`CREATE TABLE sessions (id TEXT PRIMARY KEY, project TEXT NOT NULL, path TEXT NOT NULL, size INTEGER, created TEXT, modified TEXT);
    CREATE TABLE beats (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL, project TEXT NOT NULL, seq INTEGER NOT NULL,
      ts TEXT, who TEXT NOT NULL, what TEXT, uuid TEXT, parent_uuid TEXT, is_sidechain INTEGER, is_meta INTEGER);
    CREATE INDEX beats_session_idx ON beats(session_id); CREATE INDEX beats_project_idx ON beats(project);`);
  for (const s of SESSIONS) db.query('INSERT INTO sessions (id, project, path, size, created, modified) VALUES (?,?,?,?,?,?)').run(s.id, s.project, s.path, s.size, s.created, s.modified);
  const project = (id: string) => SESSIONS.find((s) => s.id === id)!.project;
  for (const [id, seq, ts, who, what] of BEATS) db.query('INSERT INTO beats (session_id, project, seq, ts, who, what) VALUES (?,?,?,?,?,?)').run(id, project(id), seq, ts, who, what);
  db.close();
}

const doc = (id: string, source: string | null, body: string) => [
  '---', `id: ${id}`, 'type: learning', 'title: Summary', 'concepts: [session-summary]', 'created: 2026-12-03',
  source === null ? 'source: session-summary' : `source: session-summary from ${source}`, '---', '', '# Summary', '', body, '', '---', '*Added via session auto-summary*', '',
].join('\n');

/** The summary documents as core wrote them: a row, and the file the row points at (path relative to the repo root). */
export const SUMMARY_DOCS = [
  { id: 'session-summary_s-alpha', tenant_id: 'default', source_file: 'ψ/memory/session-summaries/s-alpha.md', created_at: 1780000000000, superseded_by: null as string | null, superseded_at: null as number | null, superseded_reason: null as string | null,
    concepts: ['session-summary', 'session-s-alpha', 'oracle-claude-opus-5'], content: doc('session-summary_s-alpha', 'claude-opus-5', 'Chose two database files.\n\nThe indexer backs up the whole DB each run.') },
  { id: 'session-summary_acme_s-beta', tenant_id: 'acme', source_file: 'ψ/memory/session-summaries/acme/s-beta.md', created_at: 1780000100000, superseded_by: 'learning_2026-12-04_newer', superseded_at: 1780000200000, superseded_reason: 'better summary',
    concepts: ['session-summary', 'session-s-beta'], content: doc('session-summary_acme_s-beta', null, 'Decided to supersede, never overwrite.') },
];
