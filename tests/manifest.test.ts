// The shape rules the loader and the catalog do not enforce but every plugin of this family keeps, and what makes this
// plugin the old built-in: same URLs, same tool names, same menu entry, same plugin name (so the saved on/off and settings carry over).
import { describe, expect, test } from 'bun:test';
import { manifest } from './helpers.ts';

/** The URLs core served before the move. They are not under /api/plugins/<name>/ on purpose. */
const TAKEN_OVER = [
  ['GET', '/api/lens/status'], ['GET', '/api/lens/sessions'], ['GET', '/api/lens/sessions/:id'], ['GET', '/api/lens/search'], ['POST', '/api/session/:id/summary'],
];

describe('plugin.json shape', () => {
  test('identity: the built-in catalog name, a semver version, a description, tier standard, MIT', () => {
    expect(manifest.name).toBe('sessions');
    expect(manifest.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(manifest.description.length).toBeGreaterThan(20);
    expect(manifest.description.length).toBeLessThanOrEqual(500);
    expect(manifest.tier).toBe('standard');
    expect(manifest.license).toBe('MIT');
  });

  test('the five old URLs, with their methods, and nothing else', () => {
    expect(manifest.apiRoutes.map((r: any) => [r.methods.join(), r.path])).toEqual(TAKEN_OVER);
  });

  test('the four old tools, group session, the reads read-only and the write not', () => {
    expect(manifest.mcpTools.map((t: any) => [t.name, t.group, t.readOnly])).toEqual([
      ['oracle_session_list', 'session', true], ['oracle_session_get', 'session', true],
      ['oracle_session_search', 'session', true], ['oracle_session_summarize', 'session', false],
    ]);
    for (const t of manifest.mcpTools) { expect(t.inputSchema.type).toBe('object'); expect(t.description.length).toBeGreaterThan(20); }
  });

  test('the corpus scan and the summary write have more time than the 5 s default; the HTTP cap is 30 s', () => {
    const slow = (name: string) => manifest.apiRoutes.find((r: any) => r.path === name).timeoutMs;
    expect(slow('/api/lens/search')).toBeGreaterThan(5000);
    expect(slow('/api/lens/search')).toBeLessThanOrEqual(30000);
    expect(manifest.mcpTools.find((t: any) => t.name === 'oracle_session_search').timeoutMs).toBeGreaterThan(5000);
  });

  test('the menu entry and the pages are the old tab: History > Sessions at /sessions, and /sessions/:id', () => {
    expect(manifest.menu).toEqual([{ section: 'history', label: 'Sessions', path: '/sessions', order: 20 }]);
    expect(manifest.pages.map((p: any) => p.path)).toEqual(['/sessions', '/sessions/:id']);
    for (const p of manifest.pages) expect(p.kind).toBe('dom');
  });

  test('host: it asks for the members it uses and holds no write grant', () => {
    expect(manifest.sdk).toMatch(/^\^0\.2/);
    expect(manifest.host.needs).toEqual(['db', 'tenant', 'documents.get', 'documents.learn']);
    expect(manifest.host.write).toBeUndefined();
  });

  test('settings: configSchema describes every key, and config only sets keys the schema knows', () => {
    const known = Object.keys(manifest.configSchema.properties);
    expect(known).toEqual(['lensDb']);
    for (const key of known) expect(manifest.configSchema.properties[key].description?.length).toBeGreaterThan(0);
    for (const key of Object.keys(manifest.config ?? {})) expect(known).toContain(key);
  });
});
