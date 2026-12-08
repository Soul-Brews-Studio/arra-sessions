/**
 * No corpus is an ordinary state, not an error (moved from arra-oracle-v3 tests/unit/sessions/lens-degrades.test.ts).
 *
 * Most machines never run `just export-turso`, so the session tools must report `available: false` with a reason that
 * names the fix, must not throw and must not create the file. Plus what is new with the plugin: the corpus path comes
 * from ORACLE_LENS_DB first, then the `lensDb` setting, then the default.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_LENS_PATH, lensPath, lensStatus, resetLens } from '../ss-lens.ts';
import { sessionGet, sessionList, sessionSearch } from '../ss-tools.ts';
import { beatsForSession, beatsInRange, listSessions, searchBeats } from '../ss-query.ts';
import { makeLens } from './support/seed-data.ts';

const TMP = mkdtempSync(join(tmpdir(), 'lens-absent-'));
const ORIGINAL = process.env.ORACLE_LENS_DB;
afterAll(() => {
  if (ORIGINAL) process.env.ORACLE_LENS_DB = ORIGINAL; else delete process.env.ORACLE_LENS_DB;
  resetLens();
  rmSync(TMP, { recursive: true, force: true });
});

describe('a missing corpus degrades rather than throwing', () => {
  test('lensStatus reports unavailable and names how to produce one, without creating the file', () => {
    const missing = join(TMP, 'nope.db');
    const status = lensStatus(missing);
    expect(status.available).toBe(false);
    expect(status.path).toBe(missing);
    expect(status.reason).toContain('export-turso');
    expect(existsSync(missing)).toBe(false);
  });

  test('every query returns available:false with empty results', () => {
    expect(beatsForSession(null, 'any')).toEqual({ available: false, beats: [] });
    expect(searchBeats(null, 'any')).toEqual({ available: false, beats: [] });
    expect(beatsInRange(null, '2026-01-01', '2026-12-31')).toEqual({ available: false, beats: [] });
    expect(listSessions(null)).toEqual({ available: false, sessions: [] });
  });

  test('a file that exists but is not a lens export is rejected, not half-read', () => {
    const bogus = join(TMP, 'not-a-lens.db');
    writeFileSync(bogus, 'this is not sqlite');
    const status = lensStatus(bogus);
    expect(status.available).toBe(false);
    expect(status.reason).toBeTruthy();
  });

  test('the MCP tools surface the reason instead of failing opaquely', () => {
    const config = { lensDb: join(TMP, 'absent-for-tools.db') };
    delete process.env.ORACLE_LENS_DB;
    for (const res of [sessionList({ config, body: {} }), sessionSearch({ config, body: { query: 'anything' } })]) {
      expect(res.isError).toBe(true);
      const payload = JSON.parse(res.content[0]!.text) as { success: boolean; available: boolean; reason?: string };
      expect(payload.success).toBe(false);
      expect(payload.available).toBe(false);
      expect(payload.reason).toContain('export-turso');
    }
  });

  test('a missing required argument is rejected before the corpus is even consulted', () => {
    const noId = sessionGet({ body: {}, config: { lensDb: join(TMP, 'x.db') } });
    expect(noId.isError).toBe(true);
    expect(JSON.parse(noId.content[0]!.text).error).toContain('sessionId');
    const noQuery = sessionSearch({ body: { query: '   ' }, config: { lensDb: join(TMP, 'x.db') } });
    expect(noQuery.isError).toBe(true);
    expect(JSON.parse(noQuery.content[0]!.text).error).toContain('query');
  });
});

describe('where the corpus is looked for', () => {
  test('the default, then the lensDb setting, then ORACLE_LENS_DB (as in core)', () => {
    delete process.env.ORACLE_LENS_DB;
    expect(lensPath()).toBe(DEFAULT_LENS_PATH);
    expect(lensPath({ lensDb: '/data/mine.db' })).toBe('/data/mine.db');
    expect(lensPath({ lensDb: '   ' })).toBe(DEFAULT_LENS_PATH);
    process.env.ORACLE_LENS_DB = '/data/env.db';
    expect(lensPath({ lensDb: '/data/mine.db' })).toBe('/data/env.db');
  });

  test('the setting alone is enough to read a real corpus', () => {
    delete process.env.ORACLE_LENS_DB;
    const file = join(TMP, 'real.db');
    makeLens(file);
    const res = sessionList({ config: { lensDb: file }, body: { limit: 1 } });
    expect(res.isError).toBeUndefined();
    expect(JSON.parse(res.content[0]!.text).count).toBe(1);
  });
});
