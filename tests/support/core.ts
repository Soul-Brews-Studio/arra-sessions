// Boots arra's real createApp (needs ARRA_DIR, a checkout with node_modules) on a temp data dir with the fixture
// corpus and the fixture summary documents, and answers the request cases through it. Used by the recorder (core's own
// routes) and by tests/parity.test.ts (the plugin, with core's routes switched off by ORACLE_DISABLE_EXTENSION).
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { ARRA_DIR } from '../helpers.ts';
import type { HttpCase, ToolCase } from './requests.ts';
import { makeLens, SUMMARY_DOCS } from './seed-data.ts';

export interface Answer { status: number; contentType: string | null; json: unknown }
export interface ToolAnswer { isError: boolean; text: string }

export async function bootCore(opts: { dirs: string[]; disableSessions: boolean }) {
  const root = mkdtempSync(join(tmpdir(), 'sessions-core-'));
  const lens = join(root, 'lens.db');
  makeLens(lens);
  Object.assign(process.env, { ORACLE_DATA_DIR: root, ORACLE_DB_PATH: join(root, 'oracle.db'), ORACLE_REPO_ROOT: root, ORACLE_LENS_DB: lens, ORACLE_INDEXER_ENQUEUE: '1' });
  if (opts.disableSessions) process.env.ORACLE_DISABLE_EXTENSION = 'sessions'; else delete process.env.ORACLE_DISABLE_EXTENSION;
  const src = (file: string) => import(join(ARRA_DIR, 'src', file));
  const dbMod = await src('db/index.ts');
  dbMod.resetDefaultDatabaseForTests(join(root, 'oracle.db'));
  for (const d of SUMMARY_DOCS) {
    if (d.tenant_id !== 'default') dbMod.sqlite.prepare('INSERT OR IGNORE INTO tenants (id, name, created_at, updated_at) VALUES (?, ?, 0, 0)').run(d.tenant_id, d.tenant_id);
    dbMod.sqlite.prepare(`INSERT INTO oracle_documents (id, tenant_id, type, source_file, concepts, created_at, updated_at, indexed_at, superseded_by, superseded_at, superseded_reason, created_by)
      VALUES (?, ?, 'learning', ?, ?, ?, ?, ?, ?, ?, ?, 'session_summary')`).run(d.id, d.tenant_id, d.source_file, JSON.stringify(d.concepts), d.created_at, d.created_at, d.created_at, d.superseded_by, d.superseded_at, d.superseded_reason);
    mkdirSync(dirname(join(root, d.source_file)), { recursive: true });
    writeFileSync(join(root, d.source_file), d.content);
  }
  const { createApp } = await src('server.ts');
  const { loadUnifiedPlugins } = await src('plugins/unified-loader.ts');
  const runtime = await loadUnifiedPlugins({ dirs: opts.dirs, timeoutMs: 20000 });
  const app = createApp({ unifiedPlugins: runtime });
  const clean = (text: string) => text.split(root).join('<ROOT>');
  return {
    root, lens, runtime, app, sqlite: dbMod.sqlite as import('bun:sqlite').Database,
    clean,
    async http(c: HttpCase): Promise<Answer> {
      const init: RequestInit = { method: c.method, ...(c.body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(c.body) }) };
      const res = await app.handle(new Request(`http://local.test${c.path}`, init));
      const text = clean(await res.text());
      return { status: res.status, contentType: res.headers.get('content-type'), json: text ? JSON.parse(text) : null };
    },
    async tool(c: ToolCase, call: (name: string, input: Record<string, unknown>) => Promise<{ content: Array<{ text: string }>; isError?: boolean }>): Promise<ToolAnswer> {
      const res = await call(c.tool, c.input);
      return { isError: res.isError === true, text: clean(res.content[0]!.text) };
    },
  };
}
