// What a summary written through the plugin still does differently from the one core wrote (arra's own
// tests/plugins/sdk/learn-summary-differences.test.ts pins the same list on the host side). The id, the file, created_by
// and the tenant are core's; what is below is `learn`'s, and each line is here so a change in either is seen.
// Through arra's real createApp and the real host.documents.learn; needs ARRA_DIR.
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { stage } from './helpers.ts';
import { bootCore } from './support/core.ts';

const { base } = stage();
const core = await bootCore({ dirs: [base], disableSessions: true });
const post = async () => core.http({ name: 'w', method: 'POST', path: '/api/session/diff-1/summary', body: { summary: 'Decided to keep one table, see src/plugins/sdk/documents.ts and #3142.\n\nDetails.', oracle: 'rex' } });

describe('a summary written through the plugin', () => {
  test('answers what core answered, and the row is the one core wrote', async () => {
    const res = await post();
    expect(res).toMatchObject({ status: 201, json: { data: { ok: true, source_file: 'ψ/memory/session-summaries/diff-1.md', learning_id: 'session-summary_diff-1', tenant_id: 'default' } } });
    expect(core.sqlite.query('SELECT tenant_id, type, source_file, created_by, concepts FROM oracle_documents WHERE id = ?').get('session-summary_diff-1'))
      .toEqual({ tenant_id: 'default', type: 'learning', source_file: 'ψ/memory/session-summaries/diff-1.md', created_by: 'session_summary', concepts: '["session-summary","session-diff-1","oracle-rex"]' });
  });

  test('difference 1: the file footer is the learning footer, not "Added via session auto-summary"', () => {
    const file = readFileSync(join(core.root, 'ψ/memory/session-summaries/diff-1.md'), 'utf8');
    expect(file).toEndWith('---\n*Added via Oracle Learn*\n');
    expect(file).toContain('source: session-summary from rex');
  });

  test('difference 2: the FTS row holds the body, not the frontmatter (core indexed the whole file)', () => {
    const { content } = core.sqlite.query('SELECT content FROM oracle_fts WHERE id = ?').get('session-summary_diff-1') as { content: string };
    expect(content).not.toContain('arra_id:');
    expect(content).toContain('Decided to keep one table');
  });

  test('difference 3: no learn_log row, no entity links, no pointers (core wrote all three); a backfill worker fills the last two', () => {
    const id = 'session-summary_diff-1';
    const count = (sql: string, param: string) => (core.sqlite.query(sql).get(param) as { n: number }).n;
    expect(count('SELECT COUNT(*) AS n FROM learn_log WHERE document_id = ?', id)).toBe(0);
    expect(count('SELECT COUNT(*) AS n FROM oracle_entity_links WHERE document_id = ?', id)).toBe(0);
    expect(count('SELECT COUNT(*) AS n FROM oracle_pointer_index WHERE doc_ids LIKE ?', `%"${id}"%`)).toBe(0);
  });
});
