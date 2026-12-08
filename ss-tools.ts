// The four MCP tools. They answer the text core's src/tools/sessions.ts and session-summary.ts answered (a
// ToolResponse, which the loader passes through unchanged), so an agent sees the same words.
import { lensPath, lensStatus, openLens } from './ss-lens.ts';
import type { Ctx } from './ss-model.ts';
import { beatsForSession, listSessions, searchBeats } from './ss-query.ts';
import { persistSessionSummary } from './ss-store.ts';

type ToolResponse = { content: Array<{ type: 'text'; text: string }>; isError?: boolean };
type Input = Record<string, unknown>;
// Core handed the caller's arguments to the queries as they came (a string limit still worked), so these do too.
type ListOpts = Parameters<typeof listSessions>[1];
type GetOpts = Parameters<typeof beatsForSession>[2];
type SearchOpts = Parameters<typeof searchBeats>[2];

const text = (payload: unknown, isError = false): ToolResponse => ({
  content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
  ...(isError ? { isError: true } : {}),
});

/** An MCP call carries its arguments in `body`; the loader also passes them as `args[0]`. */
export function inputOf(ctx: Ctx): Input {
  const pick = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? v as Input : null);
  return pick(ctx.body) ?? (Array.isArray(ctx.args) ? pick(ctx.args[0]) : null) ?? {};
}

const str = (v: unknown) => (typeof v === 'string' ? v : undefined);

/** One unavailable payload for every tool, so each reports the same actionable reason. */
function down(ctx: Ctx): ToolResponse | null {
  const status = lensStatus(lensPath(ctx.config));
  return status.available ? null : text({ success: false, ...status }, true);
}

export function sessionList(ctx: Ctx): ToolResponse {
  const unavailable = down(ctx);
  if (unavailable) return unavailable;
  const input = inputOf(ctx);
  const { sessions } = listSessions(openLens(lensPath(ctx.config)), input as ListOpts);
  return text({ success: true, available: true, count: sessions.length, sessions });
}

export function sessionGet(ctx: Ctx): ToolResponse {
  const input = inputOf(ctx);
  const sessionId = str(input.sessionId)?.trim();
  if (!sessionId) return text({ success: false, error: 'oracle_session_get requires sessionId' }, true);
  const unavailable = down(ctx);
  if (unavailable) return unavailable;
  const { beats } = beatsForSession(openLens(lensPath(ctx.config)), sessionId, input as GetOpts);
  return text({ success: true, available: true, sessionId, count: beats.length, turns: beats });
}

export function sessionSearch(ctx: Ctx): ToolResponse {
  const input = inputOf(ctx);
  const query = str(input.query)?.trim();
  if (!query) return text({ success: false, error: 'oracle_session_search requires query' }, true);
  const unavailable = down(ctx);
  if (unavailable) return unavailable;
  const { beats } = searchBeats(openLens(lensPath(ctx.config)), query, input as SearchOpts);
  return text({ success: true, available: true, query, includedTools: input.includeTools ?? false, count: beats.length, hits: beats });
}

export async function sessionSummarize(ctx: Ctx): Promise<ToolResponse> {
  const input = inputOf(ctx);
  const sessionId = str(input.sessionId)?.trim();
  const summary = str(input.summary)?.trim();
  const author = str(input.author)?.trim();
  if (!sessionId) return text({ success: false, error: 'oracle_session_summarize requires sessionId' }, true);
  if (!summary) return text({ success: false, error: 'oracle_session_summarize requires summary' }, true);
  if (!author) {
    return text({ success: false, error: 'oracle_session_summarize requires author — name your model or agent. Provenance is not inferable here.' }, true);
  }
  try {
    const result = await persistSessionSummary(ctx.host!, sessionId, summary, author);
    return text({ success: true, sessionId, author, documentId: result.learning_id, sourceFile: result.source_file, tenantId: result.tenant_id });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // A summary already existing is an ordinary outcome: say what to do about it, not a raw filesystem error.
    if (message.startsWith('File already exists:')) {
      return text({
        success: false,
        sessionId,
        error: `A summary already exists for session ${sessionId}.`,
        hint: 'Replacing a summary is a supersession, not an overwrite — supersede the existing document with arra_supersede so the previous summary stays readable.',
      }, true);
    }
    return text({ success: false, sessionId, error: message }, true);
  }
}
