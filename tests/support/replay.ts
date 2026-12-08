// Calls the plugin's handlers the way the loader does ({ query, params, body, config, host }), without arra: a small
// router over plugin.json's apiRoutes, and the tool handlers by name. Answers come back in the shape tests/golden/core.json
// holds (status, content type, parsed JSON), so a case recorded from core can be compared directly.
import { join } from 'node:path';
import type { HttpCase, ToolCase } from './requests.ts';
import * as plugin from '../../index.ts';
import { manifest } from '../helpers.ts';
import type { Fake } from './fake-host.ts';

const match = (pattern: string, path: string): Record<string, string> | null => {
  const a = pattern.split('/'), b = path.split('/');
  if (a.length !== b.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i]!.startsWith(':')) params[a[i]!.slice(1)] = decodeURIComponent(b[i]!);
    else if (a[i] !== b[i]) return null;
  }
  return params;
};

export async function replayHttp(c: HttpCase, fake: Fake, config: Record<string, unknown> = {}) {
  const url = new URL(`http://local.test${c.path}`);
  const query: Record<string, string> = {};
  for (const [k, v] of url.searchParams) query[k] = v; // a repeated key: the last one wins, as in arra
  for (const route of manifest.apiRoutes) {
    const params = match(route.path, url.pathname);
    if (!params || !route.methods.includes(c.method)) continue;
    const res = await (plugin as any)[route.handler]({ source: 'api', query, params, body: c.body, config, host: fake.host }) as Response;
    const text = (await res.text()).split(fake.root).join('<ROOT>');
    return { status: res.status, contentType: res.headers.get('content-type'), json: JSON.parse(text) };
  }
  throw new Error(`no route for ${c.method} ${c.path}`);
}

export async function replayTool(c: ToolCase, fake: Fake, config: Record<string, unknown> = {}) {
  const tool = manifest.mcpTools.find((t: any) => t.name === c.tool);
  const res = await (plugin as any)[tool.handler]({ source: 'mcp', args: [c.input], body: c.input, config, host: fake.host });
  return { isError: res.isError === true, text: res.content[0].text.split(fake.root).join('<ROOT>') as string };
}

export const lensConfig = (path: string) => ({ lensDb: path });
export const joinRoot = join;
