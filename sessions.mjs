// sessions.mjs: the Sessions page (History > Sessions): the recorded sessions of this machine, which of them have a
// summary, and one session's turns. A DOM page (`kind: "dom"`): the Studio calls mount(el, ctx) and keeps the title row.
// Data comes only from this plugin's own routes (/api/lens/sessions, /api/lens/sessions/:id). No innerHTML anywhere.
const CSS = `
.ss{display:flex;flex-direction:column;gap:12px;color:var(--text-primary,#e6e6ea);font:13px/1.45 ui-monospace,monospace}
.ss button{font:inherit;color:inherit;background:transparent;border:1px solid rgba(255,255,255,.18);border-radius:6px;padding:4px 10px;cursor:pointer}
.ss button:hover{border-color:rgba(255,255,255,.4)}
.ss-note,.ss-dim{color:var(--text-secondary,#9a9aa5)}
.ss-row{display:grid;grid-template-columns:7ch 1fr 20ch 8ch 16ch;gap:12px;padding:8px 12px;border-bottom:1px solid rgba(255,255,255,.07);cursor:pointer;align-items:baseline}
.ss-row:hover{background:rgba(255,255,255,.04)}
.ss-head{cursor:default;color:var(--text-secondary,#9a9aa5);text-transform:uppercase;font-size:11px;letter-spacing:.06em}
.ss-head:hover{background:none}
.ss-badge{border:1px solid rgba(255,255,255,.2);border-radius:999px;padding:0 8px;font-size:11px}
.ss-badge[data-on=true]{border-color:#4ade80;color:#4ade80}
.ss-card{border:1px solid rgba(255,255,255,.12);border-radius:8px;padding:12px;white-space:pre-wrap;overflow-wrap:anywhere}
.ss-turn{display:grid;grid-template-columns:11ch 1fr;gap:12px;padding:6px 0;border-bottom:1px solid rgba(255,255,255,.06)}
.ss-turn p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}
.ss-bar{display:flex;gap:12px;align-items:center;flex-wrap:wrap}
`;

function h(tag, attrs = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) node.setAttribute(k, v === true ? '' : String(v));
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) node.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return node;
}
const short = (id) => String(id ?? '').slice(0, 7);
const when = (ts) => (ts ? String(ts).replace('T', ' ').replace(/\..*$/, '').replace('Z', '') : '');

/** GET the plugin's own route; a 503 carries the corpus' reason, so it is returned, not thrown. */
async function read(ctx, path) {
  const res = await fetch(ctx.host.api(path));
  const body = await res.json().catch(() => null);
  if (res.ok || res.status === 503) return body ?? {};
  throw new Error(body?.error ?? `GET ${path}: HTTP ${res.status}`);
}

const notice = (text, hint) => h('div', { class: 'ss-card' }, text, hint ? h('div', { class: 'ss-dim' }, hint) : null);

function summaryBadge(s) {
  if (!s) return h('span', { class: 'ss-badge', 'data-on': 'false' }, 'no summary');
  const label = s.superseded ? 'superseded' : s.author ? `by ${s.author}` : 'summarised';
  return h('span', { class: 'ss-badge', 'data-on': String(!s.superseded) }, label);
}

async function paintList(ctx, box, state) {
  box.replaceChildren(h('div', { class: 'ss-dim' }, 'loading…'));
  const data = await read(ctx, `/api/lens/sessions?limit=${state.limit}`);
  if (data.available === false) {
    ctx.host.title({ title: 'Sessions', meta: 'no corpus' });
    return box.replaceChildren(notice(data.error ?? 'Session corpus is not available on this host.', data.hint));
  }
  const rows = data.sessions ?? [];
  ctx.host.title({ title: 'Sessions', meta: `${rows.length} recent · ${data.summarized ?? 0} summarised` });
  if (rows.length === 0) return box.replaceChildren(notice('No sessions yet.'));
  const head = h('div', { class: 'ss-row ss-head' }, h('span', {}, 'id'), h('span', {}, 'project'), h('span', {}, 'modified'), h('span', {}, 'turns'), h('span', {}, 'summary'));
  const lines = rows.map((s) => h('div', { class: 'ss-row', role: 'link', tabindex: '0', onclick: () => ctx.host.navigate(`/sessions/${encodeURIComponent(s.id)}`) },
    h('span', {}, short(s.id)), h('span', {}, s.project ?? ''), h('span', { class: 'ss-dim' }, when(s.modified)), h('span', {}, s.beats ?? 0), summaryBadge(s.summary)));
  const more = rows.length >= state.limit ? h('button', { type: 'button', onclick: () => { state.limit = Math.min(200, state.limit + 40); paintList(ctx, box, state); } }, 'Show more') : null;
  box.replaceChildren(...[head, ...lines, h('p', { class: 'ss-note' }, data.note), more].filter(Boolean));
}

async function paintDetail(ctx, box, id, state) {
  box.replaceChildren(h('div', { class: 'ss-dim' }, 'loading…'));
  const query = `limit=100&offset=${state.offset}&includeTools=${state.tools}`;
  const data = await read(ctx, `/api/lens/sessions/${encodeURIComponent(id)}?${query}`);
  const back = h('button', { type: 'button', onclick: () => ctx.host.navigate('/sessions') }, '← All sessions');
  if (data.available === false) return box.replaceChildren(back, notice(data.error ?? 'Session corpus is not available on this host.', data.hint));
  ctx.host.title({ title: 'Session', meta: short(id) });
  const toggle = h('label', { class: 'ss-dim' }, h('input', { type: 'checkbox', checked: state.tools, onchange: (e) => { state.tools = e.target.checked; state.offset = 0; paintDetail(ctx, box, id, state); } }), ' tool calls');
  const sum = data.summary;
  const summary = sum
    ? h('section', {}, h('h3', {}, 'Summary', sum.author ? h('span', { class: 'ss-dim' }, ` · ${sum.author}`) : null, sum.superseded ? h('span', { class: 'ss-dim' }, ' · superseded') : null), h('div', { class: 'ss-card' }, sum.text))
    : h('p', { class: 'ss-dim' }, 'No summary yet.');
  const turns = (data.turns ?? []).map((t) => h('div', { class: 'ss-turn' }, h('span', { class: 'ss-dim' }, t.who), h('p', {}, t.what)));
  const pager = h('div', { class: 'ss-bar' },
    state.offset > 0 ? h('button', { type: 'button', onclick: () => { state.offset = Math.max(0, state.offset - 100); paintDetail(ctx, box, id, state); } }, '← Earlier') : null,
    (data.count ?? 0) >= 100 ? h('button', { type: 'button', onclick: () => { state.offset += 100; paintDetail(ctx, box, id, state); } }, 'Later →') : null);
  box.replaceChildren(h('div', { class: 'ss-bar' }, back, toggle), summary, ...(turns.length ? turns : [notice('No turns for this session.')]), pager, h('p', { class: 'ss-note' }, data.note));
}

export default {
  name: 'sessions',
  mount(el, ctx) {
    const box = h('div', { class: 'ss-body' });
    el.append(h('div', { class: 'ss' }, h('style', {}, CSS), box));
    const id = ctx.params?.id;
    const run = id ? paintDetail(ctx, box, id, { offset: 0, tools: false }) : paintList(ctx, box, { limit: 40 });
    run.catch((error) => box.replaceChildren(notice(`Could not load: ${error instanceof Error ? error.message : error}`)));
    return { dispose() { el.replaceChildren(); } };
  },
};
