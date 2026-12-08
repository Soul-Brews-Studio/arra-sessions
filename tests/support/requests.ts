// What the recorder asks core and what the parity test asks the plugin. `loose` marks an answer that must match in
// status and error text only: Elysia's own 422 validation dump (its `details` text, with a correlation id, is the
// framework's, not ours). A written summary is exact: id, file and tenant are core's (sdk 0.2.3 `learn` identity).
export interface HttpCase { name: string; method: 'GET' | 'POST'; path: string; body?: unknown; loose?: boolean }
export interface ToolCase { name: string; tool: string; input: Record<string, unknown>; loose?: boolean }

const P = 'Soul-Brews-Studio/arra-oracle-v3';
export const HTTP_CASES: HttpCase[] = [
  { name: 'status', method: 'GET', path: '/api/lens/status' },
  { name: 'search missing q', method: 'GET', path: '/api/lens/search' },
  { name: 'search blank q', method: 'GET', path: '/api/lens/search?q=%20%20' },
  { name: 'search colon', method: 'GET', path: '/api/lens/search?q=db:push' },
  { name: 'search underscore is literal', method: 'GET', path: '/api/lens/search?q=file_path' },
  { name: 'search underscore is not a wildcard', method: 'GET', path: '/api/lens/search?q=db_push' },
  { name: 'search percent is not a wildcard', method: 'GET', path: '/api/lens/search?q=d%25h' },
  { name: 'search percent is literal', method: 'GET', path: '/api/lens/search?q=100%25' },
  { name: 'search thai', method: 'GET', path: '/api/lens/search?q=%E0%B8%9B%E0%B8%A3%E0%B8%B0%E0%B8%8A%E0%B8%B8%E0%B8%A1' },
  { name: 'search tools included', method: 'GET', path: '/api/lens/search?q=file_path&includeTools=true' },
  { name: 'search project and limit', method: 'GET', path: `/api/lens/search?q=db&project=${encodeURIComponent(P)}&limit=1` },
  { name: 'search repeated q: the last one wins', method: 'GET', path: '/api/lens/search?q=a&q=b' },
  { name: 'sessions', method: 'GET', path: '/api/lens/sessions' },
  { name: 'sessions project and limit', method: 'GET', path: `/api/lens/sessions?project=${encodeURIComponent(P)}&limit=1` },
  { name: 'sessions since', method: 'GET', path: '/api/lens/sessions?since=2026-12-02' },
  { name: 'session with summary', method: 'GET', path: '/api/lens/sessions/s-alpha' },
  { name: 'session paged with tools', method: 'GET', path: '/api/lens/sessions/s-alpha?includeTools=true&limit=2&offset=1' },
  { name: 'session with a superseded tenant summary', method: 'GET', path: '/api/lens/sessions/s-beta' },
  { name: 'session without summary', method: 'GET', path: '/api/lens/sessions/s-gamma' },
  { name: 'session unknown', method: 'GET', path: '/api/lens/sessions/nope' },
  { name: 'summary blank', method: 'POST', path: '/api/session/w-1/summary', body: { summary: '   ' } },
  { name: 'summary too long', method: 'POST', path: '/api/session/w-1/summary', body: { summary: 'x'.repeat(4001) } },
  { name: 'summary invalid session id', method: 'POST', path: '/api/session/---/summary', body: { summary: 'valid' } },
  { name: 'summary body missing summary is 422', method: 'POST', path: '/api/session/w-1/summary', body: {}, loose: true },
  { name: 'summary oracle of the wrong type is 422', method: 'POST', path: '/api/session/w-1/summary', body: { summary: 's', oracle: 5 }, loose: true },
  { name: 'summary written', method: 'POST', path: '/api/session/w-1/summary', body: { summary: 'First line.\n\nMore.', oracle: 'codex bot' } },
  { name: 'summary twice is 409', method: 'POST', path: '/api/session/w-1/summary', body: { summary: 'Again.' } },
];

export const TOOL_CASES: ToolCase[] = [
  { name: 'list', tool: 'oracle_session_list', input: {} },
  { name: 'list limited', tool: 'oracle_session_list', input: { limit: 1, project: P } },
  { name: 'get needs sessionId', tool: 'oracle_session_get', input: {} },
  { name: 'get', tool: 'oracle_session_get', input: { sessionId: 's-alpha' } },
  { name: 'get paged with tools', tool: 'oracle_session_get', input: { sessionId: ' s-alpha ', includeTools: true, limit: 2, offset: 1 } },
  { name: 'search needs query', tool: 'oracle_session_search', input: {} },
  { name: 'search', tool: 'oracle_session_search', input: { query: 'supersede' } },
  { name: 'search tools included', tool: 'oracle_session_search', input: { query: 'file_path', includeTools: true } },
  { name: 'search window', tool: 'oracle_session_search', input: { query: 'supersede', from: '2026-12-02T08:00:03.000Z', to: '2026-12-02T09:00:00.000Z' } },
  { name: 'search no hit', tool: 'oracle_session_search', input: { query: 'zzz-no-such-text' } },
  { name: 'summarize needs sessionId', tool: 'oracle_session_summarize', input: { summary: 'x', author: 'a' } },
  { name: 'summarize needs summary', tool: 'oracle_session_summarize', input: { sessionId: 's', author: 'a' } },
  { name: 'summarize needs author', tool: 'oracle_session_summarize', input: { sessionId: 's', summary: 'x' } },
  { name: 'summarize written', tool: 'oracle_session_summarize', input: { sessionId: 't-1', summary: 'A durable summary.', author: 'claude-sonnet-5' } },
  { name: 'summarize twice says supersede', tool: 'oracle_session_summarize', input: { sessionId: 't-1', summary: 'Second.', author: 'b' } },
];

/** The write cases leave a summary behind, so they run once (with the corpus), not again for the absent corpus. */
export const isWrite = (c: HttpCase | ToolCase) => ('method' in c ? c.method === 'POST' : c.tool === 'oracle_session_summarize');
