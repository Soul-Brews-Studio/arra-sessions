// Writing a summary (core's tests/http/sessions/summary.test.ts and tests/unit/tools/session-summarize.test.ts, rewritten
// for the host API): the plugin hands the document to host.documents.learn and never touches a core table itself.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { lensSessionRoute, lensSessionsRoute, summarizeRoute } from '../ss-http.ts';
import { resetLens } from '../ss-lens.ts';
import { MAX_SUMMARY_CHARS } from '../ss-model.ts';
import { persistSessionSummary } from '../ss-store.ts';
import { sessionSummarize } from '../ss-tools.ts';
import { fakeHost } from './support/fake-host.ts';
import { makeLens } from './support/seed-data.ts';

const fake = fakeHost();
const config = { lensDb: join(fake.root, 'lens.db') };
const saved = process.env.ORACLE_LENS_DB;
beforeAll(() => { delete process.env.ORACLE_LENS_DB; makeLens(config.lensDb); });
afterAll(() => { if (saved) process.env.ORACLE_LENS_DB = saved; resetLens(); rmSync(fake.root, { recursive: true, force: true }); });

const post = async (id: string, body: unknown, host = fake.host) => {
  const res = await summarizeRoute({ params: { id }, body, host, config });
  return { status: res.status, json: await res.json() as any };
};
const tool = async (input: Record<string, unknown>) => {
  const res = await sessionSummarize({ body: input, host: fake.host, config });
  return { isError: res.isError === true, body: JSON.parse(res.content[0]!.text) };
};

describe('the write goes through host.documents.learn', () => {
  test('one learn call carries the summary text, who claimed it, the concepts, and core\'s identity (id, file, created_by)', async () => {
    const before = fake.learned.length;
    const { status, json } = await post(' ../codex session/// ', { summary: '\n  Stored first line.  \n\nDetails kept.  \n', oracle: ' codex bot ' });
    expect(status).toBe(201);
    expect(fake.learned.length).toBe(before + 1);
    expect(fake.learned.at(-1)).toEqual({
      pattern: 'Stored first line.  \n\nDetails kept.',
      source: 'session-summary from codex bot',
      concepts: ['session-summary', 'session-codex-session', 'oracle-codex-bot'],
      id: 'session-summary_codex-session',
      sourceFile: 'ψ/memory/session-summaries/codex-session.md',
      createdBy: 'session_summary',
    });
    // what core answered: the id and the repo-relative file, not what `learn` returned (an absolute path)
    expect(json.data).toEqual({ ok: true, source_file: 'ψ/memory/session-summaries/codex-session.md', learning_id: 'session-summary_codex-session', tenant_id: 'default' });
  });

  test('an unattributed summary says only `session-summary`, and gets no oracle concept', async () => {
    await post('anon-1', { summary: 'No author.' });
    expect(fake.learned.at(-1)).toMatchObject({ source: 'session-summary', concepts: ['session-summary', 'session-anon-1'] });
  });

  test('the plugin has no way to write SQL: its host.db is read-only (all) and no source file runs a write statement', async () => {
    expect(Object.keys(fake.host.db)).toEqual(['all']);
    const files = (await Array.fromAsync(new Bun.Glob('ss-*.ts').scan({ cwd: join(import.meta.dir, '..') })));
    const write = /\b(INSERT INTO|DELETE FROM|UPDATE \w+ SET|DROP TABLE|ALTER TABLE|CREATE TABLE|REPLACE INTO)\b/i;
    for (const f of files) expect(await Bun.file(join(import.meta.dir, '..', f)).text()).not.toMatch(write);
  });
});

describe('what is refused, in core\'s words', () => {
  test('blank, over-long and bad-id summaries are 400 before anything is written', async () => {
    const before = fake.learned.length;
    expect(await post('v-1', { summary: '   ' })).toEqual({ status: 400, json: { success: false, error: 'Missing required field: summary' } });
    expect((await post('v-1', { summary: 'x'.repeat(MAX_SUMMARY_CHARS + 1) })).json.error).toBe(`summary exceeds max length (${MAX_SUMMARY_CHARS} chars)`);
    expect((await post('////', { summary: 'valid' })).json.error).toBe('Invalid session id');
    expect(fake.learned.length).toBe(before);
  });

  test('a body of the wrong shape is a 422', async () => {
    for (const body of [undefined, 'text', [], {}, { summary: 5 }, { summary: 's', oracle: 5 }]) expect((await post('v-2', body)).status).toBe(422);
  });

  test('a second summary for a session is a 409, also when core wrote the first (session_summary rows)', async () => {
    expect((await post('dup-1', { summary: 'First.' })).status).toBe(201);
    expect(await post('dup-1', { summary: 'Second.' })).toEqual({ status: 409, json: { success: false, error: 'Session summary already exists' } });
    expect((await post('s-alpha', { summary: 'Over core\'s own.' })).status).toBe(409);
  });

  test('persistSessionSummary throws core\'s messages, which the route and the tool translate', async () => {
    await expect(persistSessionSummary(fake.host, '////', 'x')).rejects.toThrow('Invalid session id');
    await expect(persistSessionSummary(fake.host, 'v-3', ' \n\t ')).rejects.toThrow('Invalid summary');
    await expect(persistSessionSummary(fake.host, 'v-3', 'x'.repeat(MAX_SUMMARY_CHARS + 1))).rejects.toThrow('Summary too long');
    await expect(persistSessionSummary(fake.host, 's-alpha', 'again')).rejects.toThrow('File already exists: s-alpha.md');
  });
});

describe('tenants: a summary is written under, and found in, the active tenant', () => {
  const acme = fakeHost({ tenant: 'acme', seed: false });
  const acmeCtx = { host: acme.host, config };
  afterAll(() => rmSync(acme.root, { recursive: true, force: true }));

  test('the id and file carry the tenant segment, and the row is the tenant\'s (core: session-summary_<tenant>_<session>)', async () => {
    const res = await summarizeRoute({ params: { id: 'tn-1' }, body: { summary: 'Acme summary.', oracle: 'rex' }, ...acmeCtx });
    expect(res.status).toBe(201);
    expect((await res.json() as any).data).toEqual({ ok: true, source_file: 'ψ/memory/session-summaries/acme/tn-1.md', learning_id: 'session-summary_acme_tn-1', tenant_id: 'acme' });
    expect(acme.learned.at(-1)).toMatchObject({ id: 'session-summary_acme_tn-1', sourceFile: 'ψ/memory/session-summaries/acme/tn-1.md', createdBy: 'session_summary' });
    expect(acme.db.query('SELECT tenant_id, created_by FROM oracle_documents WHERE id = ?').get('session-summary_acme_tn-1')).toEqual({ tenant_id: 'acme', created_by: 'session_summary' });
  });

  test('the 409 sees the tenant\'s own summary (the phase A gap: it landed in `default` and was invisible here)', async () => {
    const again = await summarizeRoute({ params: { id: 'tn-1' }, body: { summary: 'Twice.' }, ...acmeCtx });
    expect([again.status, (await again.json() as any).error]).toEqual([409, 'Session summary already exists']);
  });

  test('another tenant may still summarise the same session: it does not see this tenant\'s row', async () => {
    const zeta = { ...acme.host, tenant: { id: () => 'zeta', where: (alias = 'd') => ({ clause: `AND ${alias}.tenant_id = ?`, params: ['zeta'] }) } };
    const res = await summarizeRoute({ params: { id: 'tn-1' }, body: { summary: 'Zeta.' }, host: zeta, config });
    expect(res.status).toBe(201);
    expect((await res.json() as any).data).toMatchObject({ learning_id: 'session-summary_zeta_tn-1', tenant_id: 'zeta' });
  });
});

describe('oracle_session_summarize', () => {
  test('returns the document it created, and refuses an unattributed summary', async () => {
    const ok = await tool({ sessionId: 'tool-1', summary: 'A durable summary.', author: 'claude-sonnet-5' });
    expect(ok.isError).toBe(false);
    expect(ok.body).toMatchObject({ success: true, sessionId: 'tool-1', author: 'claude-sonnet-5', tenantId: 'default' });
    expect(ok.body).toMatchObject({ documentId: 'session-summary_tool-1', sourceFile: 'ψ/memory/session-summaries/tool-1.md' });
    const anon = await tool({ sessionId: 'tool-2', summary: 'Who wrote this?' });
    expect(anon.isError).toBe(true);
    expect(anon.body.error).toContain('author');
  });

  test('a second summary is a supersession decision, not an opaque error', async () => {
    const second = await tool({ sessionId: 'tool-1', summary: 'Second.', author: 'b' });
    expect(second.isError).toBe(true);
    expect(second.body.error).toContain('already exists');
    expect(second.body.hint).toContain('supersede');
  });
});

describe('a summary written through the plugin is read back by the plugin', () => {
  test('the session list tags it, with the claimed author from the source line', async () => {
    await post('s-gamma', { summary: 'Gamma said hello.', oracle: 'claude-opus-5' });
    const res = await lensSessionsRoute({ query: {}, host: fake.host, config });
    const body = (await res.json() as any).data;
    const gamma = body.sessions.find((s: any) => s.id === 's-gamma');
    expect(gamma.summary).toMatchObject({ sessionId: 's-gamma', author: 'claude-opus-5', superseded: false, supersededBy: null });
    expect(gamma.summary).toMatchObject({ documentId: 'session-summary_s-gamma', sourceFile: 'ψ/memory/session-summaries/s-gamma.md' });
    expect(body.summarized).toBe(3); // s-alpha and s-beta from core, s-gamma from the plugin
  });

  test('the detail view returns the prose without the storage wrapper', async () => {
    const res = await lensSessionRoute({ query: {}, params: { id: 's-gamma' }, host: fake.host, config });
    const summary = (await res.json() as any).data.summary;
    expect(summary.text).toBe('Gamma said hello.');
    expect(summary.content).toContain('source: session-summary from claude-opus-5');
  });

  test('a document that cannot be read still counts as a summary, with no author', async () => {
    const broken = { ...fake.host, documents: { ...fake.host.documents, get: async () => { throw new Error('gone'); } } };
    const res = await lensSessionsRoute({ query: { limit: '3' }, host: broken, config });
    const alpha = (await res.json() as any).data.sessions.find((s: any) => s.id === 's-alpha');
    expect(alpha.summary).toMatchObject({ documentId: 'session-summary_s-alpha', author: null });
  });
});
