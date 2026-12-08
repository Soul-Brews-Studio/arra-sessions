// A stand-in for `ctx.host` with the same shape as arra's (docs/sdk/plugin-sdk.d.ts) and the same behaviour where the
// plugin depends on it: db reads a real SQLite table with core's column names, documents.get reads the file a row points
// at, documents.learn writes a file and a row the way core's handleLearn does with sdk 0.2.3: the active tenant,
// `{ id, sourceFile, createdBy }` when given, else `learning_<date>_<slug>` / created_by 'oracle_learn'; a taken id or
// file throws `File already exists: <name>`. The real thing is exercised by tests/parity.test.ts (needs ARRA_DIR).
import { Database } from 'bun:sqlite';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import type { SessionsHost } from '../../ss-host.ts';
import { SUMMARY_DOCS } from './seed-data.ts';

export const SCHEMA = `CREATE TABLE oracle_documents (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL DEFAULT 'default', type TEXT NOT NULL,
  source_file TEXT NOT NULL, concepts TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, indexed_at INTEGER NOT NULL,
  superseded_by TEXT, superseded_at INTEGER, superseded_reason TEXT, created_by TEXT)`;

export interface Fake { host: SessionsHost; db: Database; root: string; learned: Array<Record<string, unknown>> }

export function fakeHost(opts: { tenant?: string; seed?: boolean } = {}): Fake {
  const root = mkdtempSync(join(tmpdir(), 'sessions-fake-'));
  const db = new Database(':memory:');
  db.exec(SCHEMA);
  const learned: Array<Record<string, unknown>> = [];
  const insert = (row: Record<string, unknown>) => db.query(
    `INSERT INTO oracle_documents (id, tenant_id, type, source_file, concepts, created_at, updated_at, indexed_at, superseded_by, superseded_at, superseded_reason, created_by)
     VALUES ($id, $tenant_id, 'learning', $source_file, $concepts, $created_at, $created_at, $created_at, $superseded_by, $superseded_at, $superseded_reason, $created_by)`,
  ).run(row as never);
  if (opts.seed !== false) {
    for (const d of SUMMARY_DOCS) {
      insert({ $id: d.id, $tenant_id: d.tenant_id, $source_file: d.source_file, $concepts: JSON.stringify(d.concepts), $created_at: d.created_at,
        $superseded_by: d.superseded_by, $superseded_at: d.superseded_at, $superseded_reason: d.superseded_reason, $created_by: 'session_summary' });
      mkdirSync(dirname(join(root, d.source_file)), { recursive: true });
      writeFileSync(join(root, d.source_file), d.content);
    }
  }
  const tenant = opts.tenant;
  const host: SessionsHost = {
    db: { all: (sql, params = []) => db.query(sql).all(...(params as never[])) as never },
    tenant: {
      id: () => tenant ?? 'default',
      where: (alias = 'd') => (tenant ? { clause: `AND ${alias}.tenant_id = ?`, params: [tenant] } : { clause: '', params: [] }),
    },
    documents: {
      async get(id) {
        const row = db.query('SELECT source_file FROM oracle_documents WHERE id = ?').get(id) as { source_file: string } | null;
        if (!row) throw new Error(`Document not found: ${id}`);
        return { content: readFileSync(join(root, row.source_file), 'utf8'), source_file: row.source_file };
      },
      async learn(input) {
        learned.push(input);
        const id = input.id ?? `learning_2026-12-08_${learned.length}-${input.pattern.slice(0, 12).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
        const file = input.sourceFile ?? `ψ/memory/learnings/${id}.md`;
        if (db.query('SELECT 1 FROM oracle_documents WHERE id = ?').get(id) || existsSync(join(root, file))) throw new Error(`File already exists: ${basename(file)}`);
        const source = input.source ?? 'Oracle Learn';
        const body = ['---', `id: ${id}`, `source: ${source}`, '---', '', `# ${input.pattern.split('\n')[0]}`, '', input.pattern, '', '---', '*Added via Oracle Learn*', ''].join('\n');
        mkdirSync(dirname(join(root, file)), { recursive: true });
        writeFileSync(join(root, file), body);
        insert({ $id: id, $tenant_id: tenant ?? 'default', $source_file: file, $concepts: JSON.stringify(input.concepts ?? []), $created_at: 1780001000000 + learned.length,
          $superseded_by: null, $superseded_at: null, $superseded_reason: null, $created_by: input.createdBy ?? 'oracle_learn' });
        return { success: true, file: join(root, file), id, embedding: 'skipped' };
      },
    },
  };
  return { host, db, root, learned };
}
