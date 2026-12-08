# PHASE-B: take sessions out of arra-oracle-v3 (#3142)

Phase A built this plugin with core untouched. This file is the removal list. Every `file:line` is measured in the arra
worktree at `43983c53` (delta). Order: do 0, then 1 to 9 in one core change, then the proof. The phase A plugin already
uses `ctx.host` (db, tenant, documents), declares `sdk ^0.2.0` and `host.needs`, and has no HTTP hop or token guard
to swap out, so there is no shim work on the plugin side: only the decisions in section A and the re-record in step 0.

## A. Decisions and blockers (read before touching core)

1. **RESOLVED by option (b) (sdk 0.2.3, `learn` takes `{ id, sourceFile, createdBy }` and writes the active tenant); the text below is the record of the question. What is left is listed in README.md and pinned in `tests/differences.test.ts`.** ~~BLOCKER (owner decision): the summary write cannot keep core's identity.~~ `host.documents.learn` accepts
   `{ pattern, source, concepts, project }` only (`docs/sdk/plugin-sdk.d.ts`, `src/plugins/sdk/documents.ts:56-62`), and
   `handleLearn` (`src/tools/learn.ts:201-257`) chooses the id (`learning_<date>_<slug>`), the file
   (`ψ/memory/learnings/` or the vault), `created_by: 'oracle_learn'`, writes no `tenant_id`, and embeds the vector.
   Core's summary was id `session-summary_<session>` (tenant: `session-summary_<tenant>_<session>`), file
   `ψ/memory/session-summaries/<session>.md`, `created_by: 'session_summary'`, tenant set, no vector
   (`src/routes/sessions/store.ts:42-111`). The plugin writes through `learn` and keeps the session in the concepts
   `session-summary` and `session-<id>`; it reads both kinds of row (`ss-summaries.ts`). What differs on the wire:
   the 201 body's `learning_id` and `source_file` (absolute path), the tool's `documentId` and `sourceFile`. Everything
   else (400, 409, 422 text aside, tool errors) is byte-identical (`tests/golden/core.json`, `tests/parity.test.ts`).
   Options, smallest first:
   - (a) accept the difference (nothing in `src/` reads `session-summary_<id>` or `created_by = 'session_summary'`
     outside the cluster: `rg "session_summary|session-summary" src` finds only `src/routes/sessions/`,
     `src/tools/session-summary.ts`, their exports in `src/tools/index.ts` and `mcp-manifest.ts`, and the dead
     `handleSessionSummary` in `src/server/handlers.ts` (step 1)); live count of such rows is 0.
   - (b) add optional `{ id, sourceFile, createdBy }` to `learn` through the SDK (`src/plugins/sdk/documents.ts`,
     `types.ts`, then `bun scripts/gen-plugin-sdk.ts`), and set `tenant_id` there. Then `ss-store.ts` passes the old
     identity and the 201 body matches core's. This is wave 0 code (`src/plugins/*`), so it needs its owner.
   - (c) a new `host.documents.put` with the same four stores `store.ts:94-111` fills (document row, `oracle_fts`,
     entity links, pointer index). Larger than (b); do it only if (b) is refused.
   Until (b) or (c): **tenancy gap**. A summary written under tenant A lands in `default` (learn sets no tenant_id), so
   the 409 check (`summaryRows(host, true)`, tenant scoped) will not see it from tenant A. Pin this with a test
   once the owner picks (a), (b) or (c); do not ship tenant isolation as working before that.
2. **Worker path (`workers/mcp`).** Keep the four entries in `src/tools/mcp-rest-map.ts:135-143` exactly as they are.
   The worker imports `remoteableMcpRestMap` (`workers/mcp/src/tools.ts:1`), which is data (name, method, path, query
   mapping), not code, and the paths are the URLs this plugin serves. So the worker keeps building and registering
   all four tools, and `workers/mcp/__tests__/mcp-tools-parity.test.ts` (map against worker) stays green. What changes
   at run time: a remote core without the plugin answers those paths with the 404 moved hint. Add one sentence to
   `workers/mcp/README.md` and `docs/deploy-cloudflare-mcp.md`: "the session tools need the `sessions` plugin on the
   server the worker points at". A plugin-provided map was rejected: the worker is built from source and cannot read
   an installed plugin. `tests/mcp/http-proxy-rest-map.test.ts:14-15,35-36` keep passing (they read the map).
3. **Streamable HTTP MCP loses the four tools (owner decision).** `src/mcp/http-policy.ts:20-30` gives the HTTP
   server an empty plugin runtime ("Plugin MCP tools are not exposed over Streamable HTTP"), and its tools come from
   the built-in registry filtered by `remoteableMcpRestMap`. Once the built-ins go, `/mcp` over HTTP stops listing
   `oracle_session_*` although the map still names them. Accept (the stdio server and the worker keep them), or let
   `http-policy.ts` serve remoteable plugin tools through the same REST map. State the choice in the PR.
4. **Does a saved tool config keep working?** Keep the four names in `TOOL_GROUPS.session`
   (`src/config/tool-groups-core.ts:11`) and the group flag (`:42`, `:62`): `oracle_handoff` and `oracle_inbox` stay
   in it, and an operator's `disabled_tools` or `enabled_tools` naming `oracle_session_*` must still apply to the plugin
   tools (their `group` is `session`). Change only the comment at `:8-10` (it says the tools appear in
   `mcp-manifest.ts`). Check `tests/mcp/tool-registry-invariant.test.ts:25-38`: it walks built-ins only, so names left
   in the group are not orphans.
5. **The Sessions page changed on purpose.** The built-in page (`frontend/src/pages/Sessions.tsx`, 244 lines) does not use
   the lens routes at all. It reads `/api/sessions` (`Sessions.tsx:69`, compat, `src/routes/compat/sessions-list.ts`)
   which answers `{ sessions: [{ name, last_seen, traces }] }` while the page reads `id`, `oracle`, `thread_count`,
   `learning_count`, `trace_count`: every row shows an empty id and zeros, and a click goes to `/sessions/undefined`.
   Its detail view fetches `/api/session/:id/context` (`Sessions.tsx:53`); `rg "session/.*context" src frontend/src`
   finds no server route, no handler and no test, so it 404s and the page falls into its empty state
   (`catch -> setContext({ id })`). I did not implement that route: the page expects `threads[]`, `learnings[]` and
   `traces[]` per session, but only `trace_log` has a `session_id` column (`src/db/schema.ts:210`); threads and learnings
   have none, so the shape could be filled for traces only and would invent the rest. **Listed as a bug, not built.**
   The plugin page (`sessions.mjs`, DOM, 95 lines) shows what the lens routes carry (sessions, summary state, turns), at
   the same two paths and the same menu entry. That is a visible change; it replaces a page that did not work.
   `/api/sessions` (compat) and `/api/session/stats` stay in core.
6. **Plugin default.** Today `sessions` is a standard, on-by-default built-in. After step 6 a fresh install has no
   Sessions tab until the plugin is installed; the 404 hint (`src/catalog/moved.ts`) and the Plugins page say so. The
   saved on/off under `settings.plugin_state.sessions` carries over because the name is the same.

## 0. Before deleting anything: re-record the goldens

`ARRA_DIR=<arra worktree> just record` (`scripts/record-golden.ts`) while core still serves the routes; commit
`tests/golden/core.json`. They exist now (27 routes and 15 tool calls, twice: corpus and absent); redo them only if
core's session code changed since `43983c53`. After step 1 the goldens are the contract and `just test` needs no
core for `tests/replay.test.ts`.

## 1. Delete from `src/`

| what | where | lines |
|---|---|---|
| route cluster | `src/routes/sessions/` (9 files incl. generated `routes.gen.ts`) | 481 |
| corpus reader | `src/sessions/lens.ts`, `src/sessions/query.ts` | 83 + 148 |
| tools | `src/tools/sessions.ts`, `src/tools/session-summary.ts` | 121 + 103 |
| extension | `src/extensions/sessions/` (`extension.ts`, `routes.ts`) | 8 |
| a fourth copy of the write path, with no caller (`rg handleSessionSummary src tests`: only its own definition and a comment) | `src/server/handlers.ts:793-826` (`handleSessionSummary`); reword the comment at `:682` ("Shared by handleLearn and handleSessionSummary") | 34 |

Total 978 lines of `src/` (944 in the issue plus the dead copy in `handlers.ts`; 92,477 to 91,499). Then `bun scripts/gen-routes.ts` (the generated `routes.gen.ts` lists go;
`tests/build/routes-generated.test.ts` fails if it is stale).

## 2. Unwire

- `src/extensions/index.ts:21` (import) and `:34` (list entry `sessions`).
- `src/extensions/routes.ts:21` (import) and `:45` (`'sessions': sessionsRoutes`).
- `src/tools/index.ts:112-113` (both `export` lines).
- `src/tools/mcp-manifest.ts:18-19` (the two imports) and `:93-99` (the comment and the four `ctxTool` rows).
- `src/config/tool-groups-core.ts:8-10`: reword the comment only (decision A4).
- Keep `src/tools/mcp-rest-map.ts:135-143` (decision A2). Reword the comment at `:135-138` to say the paths are served
  by the `sessions` plugin.
- `src/catalog/builtin.ts:96-98`: delete the `sessions` def. The plugin has the same name, so on/off and settings carry
  over (RECIPE section 4). Its menu entry (`history / Sessions / /sessions / order 20`) now comes from the plugin
  (`menu` in `plugin.json`), not from `DEFAULT_NAV`.
- `frontend/shared-ui/src/baked-menu.ts:111-112` (the baked `/sessions` item): regenerate with `bun run sync:menu:api`
  or edit the generated file the way the previous mover did (`tests/build/nav-map.test.ts`,
  `tests/build/studio-nav-default.test.ts` fail until the baked copy and `DEFAULT_NAV` agree). Check that an edited menu
  (`menu_items` rows with `touchedAt`) keeps its order (`unified-menu-seeder.ts`).
- `src/catalog/moved.ts`: add one line to `MOVED` (the table is empty at `43983c53`):
  `sessions: { repo: 'Soul-Brews-Studio/arra-sessions', paths: ['/api/lens', '/api/session/:id/summary'], tools: ['oracle_session_list', 'oracle_session_get', 'oracle_session_search', 'oracle_session_summarize'] }`.
  `movedFor` matches by plain prefix on whole segments (`src/catalog/moved.ts`, `covers`: `pathname === base ||
  pathname.startsWith(base + '/')`), so `/api/lens` covers the four lens routes but `/api/session/:id/summary` never
  matches `/api/session/abc/summary`, and the shorter `/api/session` cannot be listed (it would cover `/api/session/stats`,
  which core still serves, and `tests/build/moved-features.test.ts` fails on a listed path core still answers). So
  `covers` needs `:param` segments (about 6 lines, and a case in `tests/build/moved-features.test.ts`; that test's own
  `served()` already treats `:x` as open). `/api/session/stats` and `/api/sessions` are still core's: do not list them.

## 3. Frontend

- `frontend/src/plugins/pages.tsx:6` (import) and `:31-32` (the two `PLUGIN_PAGES` rows).
- Delete `frontend/src/pages/Sessions.tsx` (244). `rg "pages/Sessions" frontend` for other importers (none found).
- The generic plugin route (`frontend/src/plugins/PluginPage.tsx`) mounts `/sessions` and `/sessions/:id` from the
  plugin's `pages[]` (kind `dom`); `:id` reaches `mount(el, ctx)` as `ctx.params.id`.
- `cd frontend && bun run build`; the bundle drops the page and its `Spinner` import only if nothing else uses it.

## 4. Tests

Move or delete (the plugin has a replacement for each):

| core test | lines | replaced by |
|---|---|---|
| `tests/http/sessions/summary.test.ts` | 7 cases | `tests/store.test.ts`, `tests/replay.test.ts`, `tests/parity.test.ts` |
| `tests/http/sessions/summary-prose.test.ts` | 9 cases | `tests/summary-prose.test.ts` (same cases) |
| `tests/unit/sessions/query.test.ts` | 8 cases | `tests/query.test.ts` (same cases) |
| `tests/unit/sessions/lens-degrades.test.ts` | 5 cases | `tests/lens-degrades.test.ts` |
| `tests/unit/tools/session-summarize.test.ts` | 5 cases | `tests/store.test.ts` (tool section) |
| `tests/mcp/session-tools-are-listed.test.ts` | 5 cases | delete the first four; keep the last (`EVERY exported tool definition appears in the manifest`) in a smaller file, it is a general guard |

Edit, do not skip:
- `tests/http/errors/route-cluster-error-paths.test.ts:17` (import) and `:75` (the `sessions` row).
- `tests/integration/http-contract/clusters.test.ts:48` (the `sessions` row; it needs the route, so it would fail).
- `tests/unit/db/busy-timeout.test.ts:25`: remove `'src/sessions/lens.ts'` from `openers` (the plugin sets its own busy timeout, `ss-lens.ts`).
- `tests/build/route-clusters-mounted.test.ts:61`: keep `'session'` and `'sessions'` (core still serves `/api/session/stats` and `/api/sessions`); confirm both still have a route.
- `tests/build/file-size.test.ts`: `GRANDFATHERED` may only shrink; delete a row if one of the removed files was in it (`rg "sessions" tests/build/file-size.test.ts`: none at `43983c53`).
- `tests/mcp/tool-registry-invariant.test.ts`, `tests/mcp/support/server.ts:7`, `tests/mcp/http/streamable-auth.test.ts:21`: the `session` group flag stays (decision A4); if the count of listed tools is asserted, recount.
- `tests/cli/session/*` run `arra-cli session` against `/api/sessions` (compat, not moving): untouched.
- Add `tests/build/moved-features.test.ts` coverage for the new `MOVED` row if it does not read the table itself.

## 5. Docs

- `docs/RETIRED.md`, one row (format: when, what, stopped, record, succeeded by, why):

```
| 2026-12-09 | `src/routes/sessions/` (5 routes: `GET /api/lens/{status,sessions,sessions/:id,search}`, `POST /api/session/:id/summary`), `src/sessions/`, tools `oracle_session_list|get|search|summarize`, built-in def `sessions`, `frontend/src/pages/Sessions.tsx` | removed from core at <commit> | `git checkout <last-commit-with-it> -- src/routes/sessions src/sessions src/tools/sessions.ts src/tools/session-summary.ts src/extensions/sessions frontend/src/pages/Sessions.tsx` | `Soul-Brews-Studio/arra-sessions` tag `v0.1.0` | the session corpus and its summaries are an optional, machine-specific feature (a 2.7 GB external file most machines do not have), and nothing else in core reads it |
```

- `docs/http-api-reference.md:165` (the `POST /api/session/:id/summary` row): say it is served by the plugin.
- `docs/openapi.json:1611` (`/api/session/{id}/summary`): `bun scripts/export-openapi.ts`. The `/api/lens/*` routes are not in the file today; plugin routes are not in `app.routes` until the loader documents them (RECIPE R2).
- `docs/mcp-tools.md` and `README.md:60`: recount tools with `tests/docs/readme-claims.test.ts` and `claude-md-claims.test.ts`; they name counts, so run them. The four tools leave the built-in list (the registry shrinks by four).
- `docs/API.md:37` lists `/api/session/stats` (stays). `docs/specs/001-session-memory/*` is history: leave it.
- `workers/mcp/README.md` and `docs/deploy-cloudflare-mcp.md`: one sentence, decision A2.
- `arra-plugins/index.json` (sorted by name): `{ "name": "sessions", "repo": "Soul-Brews-Studio/arra-sessions", "provides": ["api", "mcp", "menu", "page"], "description": "...", "minArra": "<first core with host.documents.get and learn>" }`; `bun check.ts` prints `ok`.

## 6. Proof on a real server

Free port 47860-47899 (never 47790 or 47778), a temp `HOME` and `ORACLE_DATA_DIR`, the plugin installed in that temp
home (`just install` with `ARRA_PLUGINS` pointing at it, or `maw plugin install Soul-Brews-Studio/arra-sessions` after the
index entry), `ORACLE_LENS_DB` at a fixture built by `tests/support/seed-data.ts` (`makeLens`). Then:
1. `GET /api/lens/status`, `/api/lens/sessions`, `/api/lens/sessions/s-alpha`, `/api/lens/search?q=supersede` answer as `tests/golden/core.json`.
2. `POST /api/session/s-gamma/summary` answers 201, a repeat answers 409; the list shows the summary.
3. `oracle_session_list` appears in `tools/list` and `oracle_mcp_list_tools`; `oracle_session_get` returns the turns.
4. `GET /sessions` and `/sessions/s-alpha` open the page (ego-browser screenshot, DOM only).
5. Plugin absent: the five paths answer the moved hint (404 `{ error: 'moved to plugin', plugin: 'sessions', ... }`), no tool is listed, nothing crashes; `/api/sessions` and `/api/session/stats` still answer.
6. Stop the server.

## 7. Gate

`bunx tsc --noEmit`, `bunx tsc --noEmit -p cli`, `cd frontend && bun run build`, `bun test --isolate` on `tests/build/ tests/docs/
tests/plugins/ tests/http/plugins/ tests/mcp/ tests/http/errors/ tests/integration/http-contract/ tests/unit/db/
tests/unit/tools/`, `bun scripts/plugin-split-gate.ts <plugin> --url "GET /api/lens/status" --url "GET /api/lens/sessions"
--url "GET /api/lens/sessions/:id" --url "GET /api/lens/search" --url "POST /api/session/:id/summary" --tool
oracle_session_list --tool oracle_session_get --tool oracle_session_search --tool oracle_session_summarize --index
<arra-plugins>/index.json`, then `git merge delta` again and re-run tsc (CLAUDE.md P9). Known environmental failures:
"no test file from agents/ is reachable", 11 "+ Ollama" adapter tests, a timing flake in the `oracle_verify` and
`oracle_supersede` proxies under load, and exit 133 (bun crashing) on big `tests/http/` sweeps.
