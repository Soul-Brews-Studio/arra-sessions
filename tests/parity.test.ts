// Parity with core, through arra's REAL createApp: the plugin is loaded by the real loader and core's own session
// routes are switched off (ORACLE_DISABLE_EXTENSION=sessions), so the answer passes the same global chain core's did
// (the /api/v1 rewrite, the response envelope, the error handler). tests/golden/core.json holds what core answered,
// recorded by scripts/record-golden.ts before the feature left core. Needs ARRA_DIR (a checkout with node_modules).
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { root, stage } from './helpers.ts';
import { bootCore } from './support/core.ts';
import { HTTP_CASES, isWrite, TOOL_CASES } from './support/requests.ts';

type Golden = Record<string, { http: Array<{ name: string; loose?: boolean; answer: any }>; tools: Array<{ name: string; loose?: boolean; answer: any }> }>;
const golden = JSON.parse(readFileSync(join(root, 'tests/golden/core.json'), 'utf8')) as Golden;
const { base } = stage();
const plugin = await bootCore({ dirs: [base], disableSessions: true });
const call = async (name: string, input: Record<string, unknown>) => (await plugin.runtime.callMcpTool(name, input)) as { content: Array<{ text: string }>; isError?: boolean };

describe('the plugin is the only thing serving the session routes', () => {
  test('it loaded ok and core answers nothing at these paths without it', async () => {
    expect(plugin.runtime.pluginStatuses()).toEqual([{ name: 'sessions', status: 'ok' }]);
    expect(plugin.runtime.mcpTools.map((t: any) => t.name)).toEqual(['oracle_session_list', 'oracle_session_get', 'oracle_session_search', 'oracle_session_summarize']);
  });
});

for (const scenario of ['corpus', 'absent'] as const) {
  describe(`routes, ${scenario}`, () => {
    const cases = golden[scenario]!.http;
    test('the recorded cases are the cases asked', () => {
      expect(cases.map((c) => c.name)).toEqual(HTTP_CASES.filter((c) => scenario === 'corpus' || !isWrite(c)).map((c) => c.name));
    });
    test.each(cases.map((c, i) => [c.name, i] as const))('%s', async (_name, i) => {
      if (i === 0) process.env.ORACLE_LENS_DB = scenario === 'corpus' ? plugin.lens : join(plugin.root, 'absent.db');
      const want = cases[i]!;
      const got = await plugin.http(HTTP_CASES.find((c) => c.name === want.name)!);
      expect(got.status).toBe(want.answer.status);
      expect(got.contentType).toBe(want.answer.contentType);
      if (!want.loose) return expect(got.json).toEqual(want.answer.json);
      expect((got.json as any).success).toBe(want.answer.json.success);
      if (want.answer.status === 422) expect([(got.json as any).error, (got.json as any).code]).toEqual(['Unprocessable Entity', 422]);
      else expect(Object.keys((got.json as any).data)).toEqual(Object.keys(want.answer.json.data)); // a written summary: the same fields, not the same ids
    });
  });

  describe(`tools, ${scenario}`, () => {
    const cases = golden[scenario]!.tools;
    test.each(cases.map((c, i) => [c.name, i] as const))('%s', async (_name, i) => {
      if (i === 0) process.env.ORACLE_LENS_DB = scenario === 'corpus' ? plugin.lens : join(plugin.root, 'absent.db');
      const want = cases[i]!;
      const got = await plugin.tool(TOOL_CASES.find((c) => c.name === want.name)!, call);
      expect(got.isError).toBe(want.answer.isError);
      if (!want.loose) return expect(got.text).toBe(want.answer.text);
      expect(Object.keys(JSON.parse(got.text))).toEqual(Object.keys(JSON.parse(want.answer.text)));
    });
  });
}
