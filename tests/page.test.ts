// The Sessions page (sessions.mjs) against a tiny DOM stand-in and a stubbed fetch: what it shows for a list, for a
// session with and without a summary, for a missing corpus, and where a click goes. No browser, no arra.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { join } from 'node:path';

class El {
  children: Array<El | Text> = []; attrs: Record<string, string> = {}; handlers: Record<string, Array<(e: any) => void>> = {};
  constructor(public tag: string) {}
  setAttribute(k: string, v: string) { this.attrs[k] = v; }
  addEventListener(k: string, f: (e: any) => void) { (this.handlers[k] ??= []).push(f); }
  append(...kids: Array<El | Text>) { this.children.push(...kids); }
  replaceChildren(...kids: Array<El | Text>) { this.children = kids; }
  get nodeType() { return 1; }
  get text(): string { return this.children.map((c) => (c instanceof El ? c.text : c.data)).join(' '); }
  find(pred: (e: El) => boolean): El[] { return [...(pred(this) ? [this] : []), ...this.children.flatMap((c) => (c instanceof El ? c.find(pred) : []))]; }
  click() { for (const f of this.handlers.click ?? []) f({}); }
}
class Text { nodeType = 3; constructor(public data: string) {} }

const realFetch = globalThis.fetch;
const realDoc = (globalThis as any).document;
let answers: Record<string, { status: number; body: unknown }> = {};
const asked: string[] = [];
beforeAll(() => {
  (globalThis as any).document = { createElement: (t: string) => new El(t), createTextNode: (s: string) => new Text(s) };
  globalThis.fetch = (async (url: string) => {
    asked.push(url);
    const hit = Object.entries(answers).find(([k]) => url.includes(k));
    const { status, body } = hit?.[1] ?? { status: 404, body: { error: 'not found' } };
    return new Response(JSON.stringify(body), { status });
  }) as never;
});
afterAll(() => { globalThis.fetch = realFetch; (globalThis as any).document = realDoc; });

const page = (await import(join(import.meta.dir, '..', 'sessions.mjs'))).default;
function mount(params: Record<string, string> = {}) {
  const el = new El('div'); const titles: any[] = []; const navigated: string[] = [];
  const view = page.mount(el, { params, host: { api: (p: string) => p, title: (t: unknown) => titles.push(t), navigate: (p: string) => navigated.push(p) } });
  return { el, titles, navigated, view, settle: () => new Promise((r) => setTimeout(r, 20)) };
}
const text = (el: El) => el.text.replace(/\s+/g, ' ');

describe('the list', () => {
  test('shows each session with its summary state, titles the page, and a click opens the session', async () => {
    answers = { '/api/lens/sessions?': { status: 200, body: { data: undefined, available: true, count: 2, summarized: 1, note: 'tz note', sessions: [
      { id: 'abcdef123456', project: 'org/repo', modified: '2026-12-03T09:30:00.000Z', beats: 12, summary: { author: 'claude-opus-5', superseded: false } },
      { id: 'zzz', project: 'org/other', modified: '2026-12-02T09:00:00.000Z', beats: 3, summary: null },
    ] } } };
    const m = mount(); await m.settle();
    const t = text(m.el);
    expect(t).toContain('abcdef1'); expect(t).toContain('org/repo'); expect(t).toContain('2026-12-03 09:30:00'); expect(t).toContain('by claude-opus-5');
    expect(t).toContain('no summary'); expect(t).toContain('tz note');
    expect(m.titles.at(-1)).toEqual({ title: 'Sessions', meta: '2 recent · 1 summarised' });
    m.el.find((e) => e.attrs.role === 'link')[0]!.click();
    expect(m.navigated).toEqual(['/sessions/abcdef123456']);
  });

  test('a missing corpus shows its reason and its hint, not an error', async () => {
    answers = { '/api/lens/sessions?': { status: 503, body: { available: false, error: 'Session corpus is not available on this host.', hint: 'Set ORACLE_LENS_DB' } } };
    const m = mount(); await m.settle();
    expect(text(m.el)).toContain('Session corpus is not available on this host.');
    expect(text(m.el)).toContain('Set ORACLE_LENS_DB');
  });

  test('a server error is said, and the page does not throw', async () => {
    answers = { '/api/lens/sessions?': { status: 500, body: { error: 'boom' } } };
    const m = mount(); await m.settle();
    expect(text(m.el)).toContain('Could not load: boom');
  });
});

describe('one session', () => {
  const turns = [{ who: 'human', what: 'why two db files' }, { who: 'assistant', what: 'the indexer backs up the DB' }];
  test('shows the summary prose, the turns, and asks for the id in the path', async () => {
    answers = { '/api/lens/sessions/s%2F1': { status: 200, body: { available: true, count: 2, turns, note: 'tz', summary: { author: 'a', superseded: false, text: 'Chose two files.' } } } };
    const m = mount({ id: 's/1' }); await m.settle();
    const t = text(m.el);
    expect(asked.at(-1)).toContain('/api/lens/sessions/s%2F1?limit=100&offset=0&includeTools=false');
    expect(t).toContain('Chose two files.'); expect(t).toContain('why two db files'); expect(t).toContain('the indexer backs up the DB');
    expect(m.titles.at(-1)).toEqual({ title: 'Session', meta: 's/1' });
    m.el.find((e) => e.tag === 'button' && e.text.includes('All sessions'))[0]!.click();
    expect(m.navigated).toEqual(['/sessions']);
  });

  test('without a summary it says so; without turns it says that too', async () => {
    answers = { '/api/lens/sessions/e1': { status: 200, body: { available: true, count: 0, turns: [], summary: null } } };
    const m = mount({ id: 'e1' }); await m.settle();
    expect(text(m.el)).toContain('No summary yet.'); expect(text(m.el)).toContain('No turns for this session.');
  });

  test('dispose empties the box', async () => {
    answers = { '/api/lens/sessions/e1': { status: 200, body: { available: true, count: 0, turns: [], summary: null } } };
    const m = mount({ id: 'e1' }); await m.settle(); m.view.dispose();
    expect(m.el.children.length).toBe(0);
  });
});
