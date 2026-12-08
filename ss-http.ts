// The five routes. Each answers what core's src/routes/sessions/*.ts answered: the same JSON, the same status
// codes (400 missing `q`, 503 `available:false` with a hint, 201 / 400 / 409 on a summary). Every answer is a
// Response built by json() (ss-model.ts): it carries core's envelope and content type, and a thrown error would
// answer { ok:false } 500.
import { lensPath, lensStatus, openLens } from './ss-lens.ts';
import { asBool, asNum, json, MAX_SUMMARY_CHARS, qs, TZ_NOTE, UNAVAILABLE, type Ctx } from './ss-model.ts';
import { beatsForSession, listSessions, searchBeats } from './ss-query.ts';
import { persistSessionSummary } from './ss-store.ts';
import { summaryDetail, summaryStates } from './ss-summaries.ts';

const corpus = (ctx: Ctx) => openLens(lensPath(ctx.config));
const unavailable = () => json(UNAVAILABLE, 503);

/** Core's body schema answered a body of the wrong shape with a 422 (its `details` text is Elysia's own dump). */
function invalid(message: string): Response {
  return json({ error: 'Unprocessable Entity', code: 422, details: { message } }, 422);
}

/** Is the corpus mounted at all, and how big is it? Lets the UI render a real empty state. */
export function lensStatusRoute(ctx: Ctx) {
  const status = lensStatus(lensPath(ctx.config));
  return json({ ...status, note: status.available ? TZ_NOTE : undefined }, 200);
}

/** Keyword search. `includeTools` widens it to tool parameters: commands and paths. */
export function lensSearchRoute(ctx: Ctx) {
  const query = ctx.query ?? {};
  const q = (qs(query.q) ?? '').trim();
  if (!q) return json({ error: 'Missing required query parameter: q' }, 400);
  const result = searchBeats(corpus(ctx), q, { project: qs(query.project), limit: asNum(qs(query.limit)), includeTools: asBool(qs(query.includeTools)) });
  if (!result.available) return unavailable();
  return json({ available: true, query: q, includeTools: asBool(qs(query.includeTools)), count: result.beats.length, hits: result.beats, note: TZ_NOTE }, 200);
}

/** Sessions, newest first, each tagged with its summary state. */
export async function lensSessionsRoute(ctx: Ctx) {
  const query = ctx.query ?? {};
  const result = listSessions(corpus(ctx), { project: qs(query.project), since: qs(query.since), limit: asNum(qs(query.limit)) });
  if (!result.available) return unavailable();
  const states = await summaryStates(ctx.host!, result.sessions.map((s) => s.id));
  const sessions = result.sessions.map((s) => ({ ...s, summary: states.get(s.id) ?? null }));
  return json({ available: true, count: sessions.length, summarized: sessions.filter((s) => s.summary).length, sessions, note: TZ_NOTE }, 200);
}

/** One session's turns, plus its summary if an AI has written one. */
export async function lensSessionRoute(ctx: Ctx) {
  const query = ctx.query ?? {};
  const id = String(ctx.params?.id ?? '');
  const result = beatsForSession(corpus(ctx), id, { limit: asNum(qs(query.limit)), offset: asNum(qs(query.offset)), includeTools: asBool(qs(query.includeTools)) });
  if (!result.available) return unavailable();
  return json({ available: true, sessionId: id, count: result.beats.length, turns: result.beats, summary: await summaryDetail(ctx.host!, id), note: TZ_NOTE }, 200);
}

function persistenceError(error: unknown): { status: 400 | 409 | 500; body: { error: string } } {
  const message = error instanceof Error ? error.message : String(error);
  if (message === 'Invalid session id') return { status: 400, body: { error: 'Invalid session id' } };
  if (message === 'Invalid summary') return { status: 400, body: { error: 'Missing required field: summary' } };
  if (message === 'Summary too long') return { status: 400, body: { error: `summary exceeds max length (${MAX_SUMMARY_CHARS} chars)` } };
  if (message.startsWith('File already exists:')) return { status: 409, body: { error: 'Session summary already exists' } };
  return { status: 500, body: { error: 'Could not persist session summary' } };
}

/** POST /api/session/:id/summary, body { summary, oracle? }. */
export async function summarizeRoute(ctx: Ctx) {
  const body = ctx.body as { summary?: unknown; oracle?: unknown } | null | undefined;
  if (!body || typeof body !== 'object' || Array.isArray(body)) return invalid('body must be an object');
  if (typeof body.summary !== 'string') return invalid('body.summary must be a string');
  if (body.oracle !== undefined && typeof body.oracle !== 'string') return invalid('body.oracle must be a string');
  const summary = body.summary.trim();
  if (summary.length === 0) return json({ error: 'Missing required field: summary' }, 400);
  if (summary.length > MAX_SUMMARY_CHARS) return json({ error: `summary exceeds max length (${MAX_SUMMARY_CHARS} chars)` }, 400);
  try {
    return json(await persistSessionSummary(ctx.host!, String(ctx.params?.id ?? ''), summary, body.oracle), 201);
  } catch (error) {
    const failure = persistenceError(error);
    return json(failure.body, failure.status);
  }
}
