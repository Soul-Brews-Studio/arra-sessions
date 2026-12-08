// sessions: the lens routes over the jsonl-lens corpus, the session-summary write route, the four oracle_session_*
// tools and the Sessions page. Moved out of arra-oracle-v3 (src/routes/sessions, src/sessions, src/tools/sessions.ts,
// src/tools/session-summary.ts). Handlers are named exports and there is no `default`: the loader falls back to
// `default` when a name is missing, which would hide a typo.
export { lensStatusRoute, lensSearchRoute, lensSessionsRoute, lensSessionRoute, summarizeRoute } from './ss-http.ts';
export { sessionList, sessionGet, sessionSearch, sessionSummarize } from './ss-tools.ts';
