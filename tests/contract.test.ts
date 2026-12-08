// The loader contract: this plugin goes through arra's REAL loader (src/plugins/unified-loader.ts) and the catalog reader
// (src/catalog/installed.ts, what `installPlugin` runs on a fresh clone). Run with ARRA_DIR=<arra checkout>.
// What the handlers answer through the whole server is tests/parity.test.ts.
import { describe, expect, test } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { arra, manifest, stage } from './helpers.ts';

async function load(edit?: (dir: string) => void) {
  const { loadUnifiedPlugins } = await arra('plugins/unified-loader.ts');
  const warnings: string[] = [];
  const { base, dir } = stage(edit);
  const runtime = await loadUnifiedPlugins({ dirs: [base], warn: (m: string) => warnings.push(m), timeoutMs: 2000 });
  return { runtime, warnings, dir };
}
const edit = (change: (m: any) => void) => (dir: string) => {
  const file = join(dir, 'plugin.json');
  const m = JSON.parse(readFileSync(file, 'utf8'));
  change(m);
  writeFileSync(file, JSON.stringify(m));
};

describe('the loader accepts the plugin', () => {
  test('one plugin, no warnings, status ok, and every surface of plugin.json is registered', async () => {
    const { runtime, warnings } = await load();
    expect(warnings).toEqual([]);
    expect(runtime.pluginCount).toBe(1);
    expect(runtime.pluginStatuses()).toEqual([{ name: 'sessions', status: 'ok' }]);
    expect(runtime.mcpTools.map((t: any) => t.name)).toEqual(manifest.mcpTools.map((t: any) => t.name));
    expect(runtime.routes.length).toBe(manifest.apiRoutes.length);
    expect(runtime.menu.map((m: any) => m.path)).toEqual(['/sessions']);
  });

  test('the catalog reader (the check installPlugin runs) keeps the pages, the menu, the settings and what it provides', async () => {
    const { readInstalled } = await arra('catalog/installed.ts');
    const found = readInstalled(stage().dir);
    expect(found).not.toBeNull();
    expect(found.def.name).toBe('sessions');
    expect(found.def.tier).toBe('standard');
    expect(found.def.pages.map((p: any) => p.path)).toEqual(['/sessions', '/sessions/:id']);
    expect(found.def.menu.map((m: any) => m.label)).toEqual(['Sessions']);
    expect(Object.keys(found.def.config)).toEqual(['lensDb']);
    expect([...found.def.provides].sort()).toEqual(['api', 'mcp', 'menu', 'page']);
  });
});

describe('what the loader refuses (so a break would show here)', () => {
  test('a host member this SDK does not have makes the plugin degraded, with the name in the message', async () => {
    const { runtime } = await load(edit((m) => { m.host.needs.push('teleport'); }));
    expect(runtime.pluginStatuses()[0]).toMatchObject({ name: 'sessions', status: 'degraded', error: expect.stringContaining('teleport') });
  });

  test('a handler name that index.ts does not export is { ok:false, handler not found }, not a silent default', async () => {
    const { runtime } = await load(edit((m) => { m.mcpTools[0].handler = 'sessionListTypo'; }));
    expect(await runtime.callMcpTool('oracle_session_list', {})).toMatchObject({ ok: false, error: expect.stringContaining('handler not found') });
  });

  test('a lensDb setting of the wrong type skips the plugin with a warning', async () => {
    const { runtime, warnings } = await load(edit((m) => { m.config = { lensDb: 42 }; }));
    expect(runtime.pluginCount).toBe(0);
    expect(warnings.join('\n')).toContain('lensDb');
  });
});
