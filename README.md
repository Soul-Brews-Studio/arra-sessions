# arra-sessions

Search and read the recorded Claude and Codex sessions of a machine (the jsonl-lens corpus), see which sessions have a summary, and write one back: the lens routes, the `oracle_session_*` tools and the Sessions page of arra-oracle-v3, as a plugin.

## Install

```
maw plugin install Soul-Brews-Studio/arra-sessions
```

Update: `maw plugin update sessions`

The plugin is named `sessions`, like the built-in it replaces, so a saved on/off and its settings carry over. It reads core's `oracle_documents` through `ctx.host` and owns no table. It needs arra with sdk 0.2.3 (`host.documents.learn` with an identity).

## Quick start

Point it at a corpus once (or set `ORACLE_LENS_DB`), then:

```
curl -s 127.0.0.1:<port>/api/lens/status
curl -s "127.0.0.1:<port>/api/lens/search?q=supersede"
curl -s "127.0.0.1:<port>/api/lens/sessions?limit=5"
curl -s -X POST 127.0.0.1:<port>/api/session/<id>/summary -H 'content-type: application/json' -d '{"summary":"...","oracle":"claude-opus-5"}'
```

| route | what it does |
|---|---|
| `GET /api/lens/status` | is the corpus mounted, how many sessions and beats |
| `GET /api/lens/search?q=` | keyword search over the turns; `project`, `limit`, `includeTools=true` |
| `GET /api/lens/sessions` | sessions, newest first, each with its summary state; `project`, `since`, `limit` |
| `GET /api/lens/sessions/:id` | one session's turns plus its summary; `limit`, `offset`, `includeTools` |
| `POST /api/session/:id/summary` | store a summary `{ summary, oracle? }`: 201, 400, 409 |

| MCP tool | what it does |
|---|---|
| `oracle_session_list` | list recorded sessions, newest first |
| `oracle_session_get` | read one session's conversation by id |
| `oracle_session_search` | search what was said across all sessions |
| `oracle_session_summarize` | write a summary back as a document (needs `author`) |

The page is History > Sessions (`/sessions`, `/sessions/:id`). The answers are the ones arra-oracle-v3 gave before the move: same JSON, same status codes, same tool text (`tests/golden/core.json` holds what core answered).

## Configuration

| setting | default | meaning |
|---|---|---|
| `lensDb` | `/opt/data/.lens/all.db` | path of the jsonl-lens corpus (an SQLite export, opened read-only) |
| `ORACLE_LENS_DB` (env) | unset | wins over `lensDb`, as it did in core |

Without a corpus every route answers 503 `available:false` with a hint, and every tool says why. The rest of arra is unaffected.

## Notes

- A summary is an ordinary `oracle_documents` row. The plugin hands it to `host.documents.learn` and never writes a core table; its `host.db` is read-only.
- A summary has core's identity: id `session-summary_<session>` (`session-summary_<tenant>_<session>` under a tenant), file `ψ/memory/session-summaries/[<tenant>/]<session>.md`, `created_by` `session_summary`, written under the active tenant. The 201 body and the tool answer are core's, byte for byte (`tests/golden/core.json`). This needs sdk 0.2.3: `host.documents.learn` takes `{ id, sourceFile, createdBy }` there.
- What a summary still does differently from core's, all of it `learn`'s own behaviour (pinned in `tests/differences.test.ts`): the file footer is `*Added via Oracle Learn*` (core: `*Added via session auto-summary*`); the FTS row holds the body, not the frontmatter; the vector is embedded or queued (core wrote none); `project` is filled from the server's repo root when it sits in a ghq tree (core left it empty); no `learn_log` row, entity links or pointer index rows are written at once (core wrote all three; the backfill workers add the links and pointers later).
- Summaries an earlier build of this plugin wrote as `learning_<date>_<slug>` are still found, by their concepts.
- Corpus timestamps are +7h and labelled UTC upstream (jsonl-lens#1); the payload says so in `note` and nothing is corrected.
- The corpus scan can take seconds: search has a 25 s limit (`timeoutMs`), the HTTP cap is 30 s.
- Plugin MCP tools are not served over arra's Streamable HTTP endpoint; the Cloudflare worker reaches the same data through the routes above.
- The browser page is DOM only (no `innerHTML`) and reads only this plugin's own routes.

## Development

```
git clone https://github.com/Soul-Brews-Studio/arra-oracle-v3 ../arra-oracle-v3 && (cd ../arra-oracle-v3 && bun install)
just check test
```

`just test` runs `bun test --isolate tests/`: hygiene and manifest rules, queries, the write path, the page, a replay of every route and tool against `tests/golden/core.json` (no arra needed), and, through `ARRA_DIR`, the loader contract and `tests/parity.test.ts` (the same cases through arra's real `createApp`). `just record` re-records the goldens from a core that still has the routes.

Versioning: CalVer `yy.m.d-alpha.HMM`, `just calver` to bump.
