// The plugin's handlers against what core answered (tests/golden/core.json, recorded by scripts/record-golden.ts):
// same status, same content type, same JSON, same tool text. This needs no arra checkout: the host is a fake with core's
// table and files. tests/parity.test.ts runs the same cases through arra's real createApp when ARRA_DIR is set.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './helpers.ts';
import { resetLens } from '../ss-lens.ts';
import { fakeHost } from './support/fake-host.ts';
import { replayHttp, replayTool } from './support/replay.ts';
import { HTTP_CASES, TOOL_CASES } from './support/requests.ts';
import { makeLens } from './support/seed-data.ts';

const golden = JSON.parse(readFileSync(join(root, 'tests/golden/core.json'), 'utf8'));
const fake = fakeHost();
const lens = join(fake.root, 'lens.db');
const savedEnv = process.env.ORACLE_LENS_DB;
beforeAll(() => { makeLens(lens); });
afterAll(() => {
  if (savedEnv === undefined) delete process.env.ORACLE_LENS_DB; else process.env.ORACLE_LENS_DB = savedEnv;
  resetLens();
  rmSync(fake.root, { recursive: true, force: true });
});

for (const scenario of ['corpus', 'absent'] as const) {
  describe(`handlers answer what core answered: ${scenario}`, () => {
    const setScenario = () => { process.env.ORACLE_LENS_DB = scenario === 'corpus' ? lens : join(fake.root, 'absent.db'); resetLens(); };
    test.each(golden[scenario].http.map((c: any, i: number) => [c.name, i]))('route: %s', async (...args: unknown[]) => {
      const i = args[1] as number;
      setScenario();
      const want = golden[scenario].http[i];
      const got = await replayHttp(HTTP_CASES.find((c) => c.name === want.name)!, fake);
      expect(got.status).toBe(want.answer.status);
      expect(got.contentType).toBe(want.answer.contentType);
      if (!want.loose) return expect(got.json).toEqual(want.answer.json);
      expect(got.json.success).toBe(want.answer.json.success);
      if (want.answer.status === 422) expect([got.json.error, got.json.code]).toEqual(['Unprocessable Entity', 422]);
      else expect(Object.keys(got.json.data)).toEqual(Object.keys(want.answer.json.data));
    });
    test.each(golden[scenario].tools.map((c: any, i: number) => [c.name, i]))('tool: %s', async (...args: unknown[]) => {
      const i = args[1] as number;
      setScenario();
      const want = golden[scenario].tools[i];
      const got = await replayTool(TOOL_CASES.find((c) => c.name === want.name)!, fake);
      expect(got.isError).toBe(want.answer.isError);
      if (!want.loose) return expect(got.text).toBe(want.answer.text);
      expect(Object.keys(JSON.parse(got.text))).toEqual(Object.keys(JSON.parse(want.answer.text)));
    });
  });
}
