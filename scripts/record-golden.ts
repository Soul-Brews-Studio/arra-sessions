// Records what arra-oracle-v3's OWN session routes and tools answer today, into tests/golden/. Run it against core
// BEFORE the feature leaves core (PHASE-B.md); after that the goldens are the contract and core is not needed.
//   ARRA_DIR=<arra checkout with node_modules> bun scripts/record-golden.ts
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { bootCore } from '../tests/support/core.ts';
import { ARRA_DIR, root } from '../tests/helpers.ts';
import { HTTP_CASES, isWrite, TOOL_CASES } from '../tests/support/requests.ts';

const core = await bootCore({ dirs: [], disableSessions: false });
const tools: Record<string, (ctx: unknown, input: never) => Promise<{ content: Array<{ text: string }>; isError?: boolean }>> = {
  oracle_session_list: (await import(join(ARRA_DIR, 'src/tools/sessions.ts'))).handleSessionList,
  oracle_session_get: (await import(join(ARRA_DIR, 'src/tools/sessions.ts'))).handleSessionGet,
  oracle_session_search: (await import(join(ARRA_DIR, 'src/tools/sessions.ts'))).handleSessionSearch,
  oracle_session_summarize: (await import(join(ARRA_DIR, 'src/tools/session-summary.ts'))).handleSessionSummarize,
};
const call = (name: string, input: Record<string, unknown>) => tools[name]!({}, input as never);

const golden: Record<string, { http: unknown[]; tools: unknown[] }> = {};
for (const scenario of ['corpus', 'absent']) {
  process.env.ORACLE_LENS_DB = scenario === 'corpus' ? core.lens : join(core.root, 'absent.db');
  const http = [];
  for (const c of HTTP_CASES) if (scenario === 'corpus' || !isWrite(c)) http.push({ ...c, answer: await core.http(c) });
  const tool = [];
  for (const c of TOOL_CASES) if (scenario === 'corpus' || !isWrite(c)) tool.push({ ...c, answer: await core.tool(c, call) });
  golden[scenario] = { http, tools: tool };
}
writeFileSync(join(root, 'tests/golden/core.json'), JSON.stringify(golden, null, 2) + '\n');
console.log(`recorded ${HTTP_CASES.length} routes and ${TOOL_CASES.length} tool calls, twice (corpus, absent)`);
process.exit(0);
