// Shared by the lens routes and the MCP tools. Same words and same payloads as core's src/routes/sessions/model.ts
// (copied from arra-oracle-v3 43983c53): a UI or an agent that reads them must see no difference.

export const MAX_SUMMARY_CHARS = 4000;

/**
 * Timestamps come from the corpus as-is. `jsonl-lens/src/export-turso.ts:62-63` adds 7h to a UTC instant and
 * re-serialises it with `.toISOString()`, so every `ts` claims UTC while carrying Bangkok local time
 * (Soul-Brews-Studio/jsonl-lens#1). We do not correct it, we say so in the payload.
 */
export const TZ_NOTE = 'ts values are +7h and mislabelled UTC upstream (jsonl-lens#1); ordering is self-consistent';

export const UNAVAILABLE = {
  available: false,
  error: 'Session corpus is not available on this host.',
  hint: 'Set ORACLE_LENS_DB, or run `just export-turso` in jsonl-lens to build /opt/data/.lens/all.db',
};

export const asBool = (v: string | undefined) => v === 'true' || v === '1';
export const asNum = (v: string | undefined) => (v === undefined ? undefined : Number(v));

/** What a handler is called with (the loader's context). Only the members this plugin reads are typed. */
export interface Ctx {
  source?: string;
  params?: Record<string, unknown>;
  query?: Record<string, unknown>;
  body?: unknown;
  args?: unknown;
  config?: Record<string, unknown>;
  host?: import('./ss-host.ts').SessionsHost;
}

/** A query value as core's `t.Optional(t.String())` sees it: a string, or nothing. */
export const qs = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

/**
 * A JSON answer with an explicit status (a plain returned object is always a 200).
 *
 * Core wraps every plain object a route returns in an envelope (`src/middleware/response-format.ts`): `{ success: true,
 * data: body, ...body }` below 400 and `{ success: false, error, ...body }` from 400. A route that returns a `Response`
 * is left alone by that middleware, and so is a plugin's, so a non-200 answer builds the envelope itself, with the
 * keys in the order core produced them. A 200 stays a plain object and gets the envelope from core.
 */
export function json(body: Record<string, unknown>, status: number): Response {
  const payload = status < 400
    ? { success: true, data: body, ...body }
    : { success: false, error: typeof body.error === 'string' ? body.error : 'Request failed', ...body };
  return new Response(JSON.stringify(payload), { status, headers: { 'content-type': 'application/json' } });
}

/** The session id as it appears in a document id, a concept and a file name. Same rule as core's store.ts. */
export function safeSegment(value: string, limit: number): string {
  const normalized = value.trim().replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/-+/g, '-');
  return normalized.slice(0, limit).replace(/^[._-]+|[._-]+$/g, '');
}
