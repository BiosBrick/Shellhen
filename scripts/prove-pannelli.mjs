// Prove dei pannelli: invio multiplo, selezione, chiusura, File, desktop e porte dopo un cambio di linea.
//   npm run prove:unita
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

// ---- il minimo di una pagina ----

/** L'evento passa prima dai genitori e poi risale, come in un browser. */
class El {
  kids = []; attrs = {}; style = { setProperty() {} }; dataset = {}; value = ""; hidden = false; parentElement = null; on = [];
  classList = { add() {}, remove() {}, toggle() {}, contains: () => false };
  constructor(tag = "div") { this.tag = tag; }
  get firstChild() { return this.kids[0]; }
  get children() { return this.kids.filter((k) => k instanceof El); }
  get text() { return this.kids.map((k) => (k instanceof El ? k.text : k)).join(""); }
  get textContent() { return this.text; }
  set textContent(t) { this.replaceChildren(t); }
  append(...all) { for (const k of all) { if (k instanceof El) { k.remove(); k.parentElement = this; } this.kids.push(k); } }
  replaceChildren(...all) { for (const k of this.children) k.parentElement = null; this.kids = []; this.append(...all); }
  remove() { if (this.parentElement) this.parentElement.kids = this.parentElement.kids.filter((k) => k !== this); this.parentElement = null; }
  setAttribute(k, v) { this.attrs[k] = v; }
  contains(x) { for (; x; x = x.parentElement) if (x === this) return true; return false; }
  addEventListener(type, f, how) { this.on.push({ type, f, first: how === true || !!how?.capture, once: !!how?.once }); }
  removeEventListener(type, f) { this.on = this.on.filter((x) => x.type !== type || x.f !== f); }
  hear(e, first) {
    for (const x of this.on.filter((x) => x.type === e.type && x.first === first)) {
      if (x.once) this.removeEventListener(x.type, x.f);
      x.f(e);
    }
  }
  fire(type, over = {}) {
    const e = { type, target: this, button: 0, preventDefault() {}, stopPropagation() {}, ...over };
    const path = [];
    for (let x = this; x; x = x.parentElement) path.push(x);
    path.push(win);
    for (const x of [...path].reverse()) x.hear(e, true);
    for (const x of path) x.hear(e, false);
  }
  find(ok) { return this.children.flatMap((k) => [...(ok(k) ? [k] : []), ...k.find(ok)]); }
  focus() {}
  getClientRects() { return [{}]; }
}
const win = Object.assign(new El("window"), { setTimeout, clearTimeout });
const body = new El("body");
Object.assign(globalThis, { window: win, matchMedia: () => ({ matches: false, addEventListener() {} }), localStorage: {}, ResizeObserver: class { observe() {} disconnect() {} } });
globalThis.document = { body, activeElement: body, hidden: false, documentElement: new El(), getElementById: () => body, querySelector: () => null };
const { Terminal } = (await import("@xterm/xterm")).default;

const h = (tag, props = {}, ...kids) => {
  const e = Object.assign(new El(tag), props);
  e.append(...kids.flat().filter((k) => k || k === 0));
  return e;
};
const tr = (s, ...v) => (typeof s === "string" ? s : s.reduce((a, p, i) => a + v[i - 1] + p));
const settle = () => new Promise((ok) => setTimeout(ok, 5));

const load = (name, deps, rest = () => ({})) => {
  const out = {};
  const js = ts.transpile(readFileSync(new URL(`../src/${name}.ts`, import.meta.url), "utf8"), { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });
  new Function("exports", "require", "addEventListener", "dispatchEvent", "navigator", js)(out, (k) => deps[k] ?? rest(k), () => {}, () => {}, { userAgent: "" });
  return out;
};

/** Ciò che i moduli si aspettano intorno, con le risposte del motore date dalla prova. */
function world(answer = () => null) {
  const w = { calls: [], asked: [], said: [], copied: [], settings: { rightClick: "menu", reconnect: false, scrollback: 100, fontSize: 13, cursor: "block" } };
  let n = 0;
  const invoke = async (cmd, args) => {
    w.calls.push([cmd, args]);
    return cmd === "conn_info" ? [] : answer(cmd, args);
  };
  class Term extends Terminal {
    focused = 0; picked = "";
    loadAddon() {}
    focus() { this.focused++; }
    hasSelection() { return !!this.picked; }
    getSelection() { return this.picked; }
  }
  const any = class { constructor() { return new Proxy(this, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => ((t[k] = v), true) }); } };
  w.deps = {
    "@tauri-apps/api/core": { invoke, Channel: class {} },
    "@tauri-apps/plugin-clipboard-manager": { writeText: async (t) => { w.copied.push(t); } },
    "@xterm/xterm": { Terminal: Term },
    "@xterm/addon-fit": { FitAddon: any }, "@xterm/addon-search": { SearchAddon: any }, "@xterm/addon-web-links": { WebLinksAddon: any },
    "./access": { still: matchMedia(), sharp: matchMedia(), point() {}, splitter() {} },
    "./api": { isMac: false, isSsh: (s) => !!s && s.protocol !== "rdp", isPlace: () => false, protocol: (s) => s.protocol ?? "ssh", label: (s) => s.name, address: (s) => s.host, uid: () => `u${++n}`, explain: String, bytes: String, write: (ids, d) => invoke("term_write", { ids, d }) },
    "./defaults": { envOf: () => "", jumpOf: (s) => s.jump, userOf: () => "" },
    "./i18n": { tr, engine: String, locale: "it" },
    "./marks": { Marks: any }, "./unicode": { useWidths() {} }, "./lens": { Lens: any }, "./story": { Memory: any },
    "./settings": { settings: w.settings, systemLight: matchMedia(), terminalFont: () => "monospace", terminalTheme: () => ({ background: "#000000" }), lightTerminal: () => false },
    "./ui": {
      h, icon: () => h("i"), menu() {}, toast: (t) => w.said.push(t), fail: (e) => w.said.push(`! ${e}`), helpButton: () => null,
      iconButton: (_, text, onclick) => h("button", { onclick }, text),
      confirm: async (...a) => { w.asked.push(a); return false; },
      dialog: async (o) => { w.asked.push([o.title]); return w.reply ?? null; },
    },
  };
  w.terminal = w.deps["./terminal"] = load("terminal", w.deps);
  w.count = (cmd) => w.calls.filter((c) => c[0] === cmd).length;
  /** Una scheda con terminali accesi, senza server. */
  w.tab = (name, panes = 1) => {
    const t = new w.terminal.Tab({ id: name, name, tunnels: [] });
    w.terminal.tabs.push(t);
    for (let i = 0; i < panes; i++) {
      const p = new w.terminal.Pane(t);
      p.live = true;
      t.panes.push(p);
      t.current = p;
      t.el.append(p.el);
    }
    return t;
  };
  return w;
}
const button = (root, text) => root.find((e) => e.tag === "button" && e.text === text)[0];

// ---- invio multiplo ----

test("scrivendo in più terminali le risposte automatiche tornano solo a chi le ha chieste", async () => {
  const w = world();
  const [a, b] = [w.tab("a"), w.tab("b")].map((t) => t.panes[0]);
  w.terminal.activate(b.tab);
  const sent = () => w.calls.splice(0).filter((c) => c[0] === "term_write").map(([, x]) => [x.d, x.ids]);
  const ask = async (p, text) => { await new Promise((ok) => p.term.write(text, ok)); return sent(); };
  await w.terminal.setBroadcast("all");
  // Le risposte vere di xterm: identità, stato, posizione, modi, impostazioni e fuoco.
  for (const q of ["\x1b[c", "\x1b[>c", "\x1b[5n", "\x1b[6n", "\x1b[?6n", "\x1b[?1$p", "\x1b[4$p", "\x1bP$qm\x1b\\"]) {
    const got = await ask(a, q);
    assert.equal(got.length, 1, JSON.stringify(q));
    assert.deepEqual(got[0][1], [a.id], JSON.stringify(got));
  }
  const type = (p, d) => { p.term.input(d); return sent(); };
  for (const d of ["\x1b[I", "\x1b[O", "\x1b[<0;10;5M", "\x1b[<0;10;5m", "\x1b[M !!", "\x1b[8;24;80t", "\x1b[?1;0;256S", "\x1b]10;rgb:ff/ff/ff\x1b\\", "\x1b[1;2R"]) {
    assert.deepEqual(type(a, d), [[d, [a.id]]], JSON.stringify(d));
  }
  // I tasti e ciò che si incolla arrivano a tutti.
  for (const d of ["l", "\r", "\x1b", "\x1b[A", "\x1bOA", "\x1bOP", "\x1b[1;5C", "\x1b[3~", "\x1b[15~", "\x1b[Z", "\x1bP", "\x1b]", "\x1b[200~a\x1b[0n\x1b[201~"]) {
    assert.deepEqual(type(a, d), [[d, [a.id, b.id]]], JSON.stringify(d));
  }
  // Con il solo invio nella scheda in vista, un programma in un'altra riceve comunque la sua risposta.
  await w.terminal.setBroadcast("tab");
  assert.deepEqual((await ask(a, "\x1b[6n")).map((x) => x[1]), [[a.id]]);
});

// ---- selezione ----

test("la selezione si copia anche rilasciando il mouse fuori dal terminale, e una volta sola", async () => {
  const w = world();
  w.settings.copyOnSelect = true;
  const p = w.tab("a").panes[0];
  body.append(p.tab.el);
  p.term.picked = "uno";
  for (const [i, where] of [body, p.el].entries()) {
    p.el.fire("mousedown");
    where.fire("mouseup");
    await settle();
    assert.deepEqual(w.copied, Array(i + 1).fill("uno"));
  }
  // Un clic altrove non c'entra, e un pannello chiuso non copia più.
  body.fire("mouseup");
  p.el.fire("mousedown");
  p.dispose();
  body.fire("mouseup");
  await settle();
  assert.equal(w.copied.length, 2);
  assert.equal(win.on.filter((x) => x.type === "mouseup").length, 0);
});

// ---- chiusura ----

test("chiudere l'unico pannello chiede come chiudere la scheda", async () => {
  const w = world();
  const t = w.tab("a");
  await t.closePane(t.panes[0]);
  assert.deepEqual([w.asked.length, w.terminal.tabs.includes(t)], [1, true]);
  // Fissata, anche se non è più attiva.
  t.panes[0].live = false;
  t.pinned = true;
  await t.closePane(t.panes[0]);
  assert.deepEqual([w.asked.length, w.terminal.tabs.includes(t)], [2, true]);
  w.reply = {};
  await t.closePane(t.panes[0]);
  assert.equal(w.terminal.tabs.includes(t), false);
});

test("chiudendo una scheda dalla pagina iniziale si resta lì", async () => {
  for (const home of [true, false]) {
    const w = world();
    let open = false;
    w.terminal.activateHooks.push(() => { open = false; });
    w.terminal.setAtHome(() => open);
    const [a, b] = [w.tab("a"), w.tab("b")];
    w.terminal.activate(a);
    await w.terminal.setBroadcast("tab");
    b.activity = true;
    open = home;
    w.terminal.closeTab(a);
    assert.equal(w.terminal.active, b);
    assert.deepEqual([open, b.current.term.focused, b.activity, b.el.hidden, w.terminal.broadcast], [home, home ? 0 : 1, home, false, null]);
  }
});

// ---- pannello File ----

test("passando a un altro server non resta nulla dei file di prima", async () => {
  let reply = () => ({ path: "/etc", entries: [{ name: "a.conf", path: "/etc/a.conf" }] });
  const w = world((cmd) => (cmd === "sftp_list" ? reply() : null));
  const tab = (id) => ({ connId: id, connected: true, session: { name: id }, path: "", get host() { return this; } });
  const [a, b] = [tab("A"), tab("B")];
  const now = { active: a };
  const files = load("files", {
    ...w.deps, "./terminal": { get active() { return now.active; } }, "./admin": { isAdmin: () => false, banner: () => h("div"), adminHooks: [] },
    "./rows": { Rows: class { fill() {} paint() {} show() {} } },
  });
  const root = files.filesView();
  await settle();
  const [list] = root.find((e) => e.className === "list");
  const [path] = root.find((e) => e.className === "path");
  const press = async (key, over = {}) => { list.onkeydown({ key, preventDefault() {}, ...over }); await settle(); };
  await press("a", { ctrlKey: true });
  await press("Delete");
  assert.equal(w.asked.length, 1);
  assert.match(w.asked[0][1], /^Su A\./);

  // B non risponde, poi rifiuta: l'elenco è vuoto, e lo è davvero.
  const quiet = async () => {
    await press("Delete");
    await press("a", { ctrlKey: true });
    await press("Delete");
    await press("Enter");
    assert.deepEqual([w.asked.length, w.count("sftp_delete")], [1, 0]);
  };
  let refuse;
  reply = () => new Promise((_, no) => { refuse = no; });
  b.path = "/srv";
  now.active = b;
  files.filesView();
  assert.equal(path.value, "/srv");
  await quiet();
  refuse("no");
  await settle();
  await quiet();

  // Una cartella rifiutata sullo stesso server lascia l'elenco com'era.
  reply = () => ({ path: "/srv", entries: [{ name: "b", path: "/srv/b" }] });
  await press("Backspace");
  reply = () => { throw "no"; };
  await press("Backspace");
  await press("a", { ctrlKey: true });
  await press("Delete");
  assert.equal(w.asked.length, 2);
});

// ---- desktop con il programma del sistema ----

/** Una scheda RDP attraverso un jump host; ogni tunnel riceve una porta nuova. */
function desktop(viewer) {
  let port = 5000;
  const w = world((cmd) => (cmd === "tunnel_start" ? ++port : null));
  let outside;
  load("desktop", { ...w.deps, "@novnc/novnc": {}, "./rdp": { rdpTab: (_, run) => { outside = run; return { el: h("div"), live: false }; } } });
  const tab = new w.terminal.Tab({ id: "d", name: "d", protocol: "rdp", host: "pc", port: 3389, jump: "j", viewer, tunnels: [] });
  w.terminal.tabs.push(tab);
  tab.start();
  const last = () => w.calls.filter((c) => c[0] === "rdp_open").at(-1)?.[1].port;
  const steps = () => w.calls.splice(0).map((c) => c[0]).filter((c) => c !== "conn_info");
  return { w, tab, last, steps, open: async () => { await (outside ? outside() : button(tab.view.el, "Apri Desktop remoto").onclick()); await settle(); } };
}

test("caduto il jump host il desktop si riapre su una linea nuova", async () => {
  for (const viewer of ["system", ""]) for (const reconnect of [true, false]) {
    const d = desktop(viewer);
    d.w.settings.reconnect = reconnect;
    if (!viewer) await d.open();
    await settle();
    assert.equal(d.last(), 5001);
    assert.deepEqual(d.steps(), ["connect", "tunnel_start", "rdp_open"]);
    // Con la linea viva non si tocca nulla: un desktop aperto si chiuderebbe.
    await d.open();
    assert.equal(d.last(), 5001);
    assert.deepEqual(d.steps(), ["rdp_open"]);

    const before = d.tab.connId;
    d.tab.closed();
    if (viewer) assert.deepEqual([d.tab.live, /caduta/.test(d.tab.view.el.text)], [false, true]);
    assert.deepEqual(d.steps(), []);
    await d.open();
    assert.equal(d.last(), 5002);
    assert.notEqual(d.tab.connId, before);
    // Lo chiede una persona: alle domande può rispondere.
    assert.equal(d.w.calls.find((c) => c[0] === "connect")[1].automatic, false);
    assert.deepEqual(d.steps(), ["disconnect", "connect", "tunnel_start", "rdp_open"]);
    await d.open();
    assert.deepEqual(d.steps(), ["rdp_open"]);
  }
});

test("dopo Riconnetti il programma del sistema usa la porta nuova", async () => {
  const d = desktop("");
  await d.open();
  await d.tab.connect(true);
  await d.open();
  assert.equal(d.last(), 5002);
});

// ---- cruscotto ----

async function dashboard(id = "s") {
  let port = 7000;
  const list = [{ port: 8080, address: "127.0.0.1", process: "uno" }, { port: 8080, address: "10.0.0.5", process: "due" }];
  const w = world(async (cmd, a) => (cmd === "tunnel_start" ? (await settle(), ++port) : cmd === "server_read" && a.what === "ports" ? list : null));
  const chart = class { el = h("div"); add() {} missing() {} };
  const strip = Object.assign(h("div"), { hidden: true });
  const server = load("server", { ...w.deps, "./admin": { banner: () => strip, isAdmin: () => false }, "./chart": { PercentChart: chart } });
  server.openServer({ id, name: "s", host: "h", tunnels: [] });
  const tab = w.terminal.active;
  await settle();
  button(tab.el, "Porte").onclick();
  await settle();
  return { w, tab, rows: () => tab.el.find((e) => e.tag === "tr").slice(1), act: async (i, text) => { button(tab.el.find((e) => e.tag === "tr")[i + 1], text).onclick(); } };
}

test("fermato il tunnel di una porta, il cruscotto ne apre uno nuovo", async (t) => {
  const { w, tab, rows, act } = await dashboard();
  t.after(() => tab.dispose());
  // Due clic di fila aprono un tunnel solo.
  void act(0, "Apri nel browser");
  void act(0, "Copia indirizzo locale");
  await settle(); await settle();
  assert.deepEqual([w.count("tunnel_start"), w.copied], [1, ["localhost:7001"]]);
  assert.match(rows()[0].text, /localhost:7001/);
  // La stessa porta su un altro indirizzo è un altro servizio.
  assert.doesNotMatch(rows()[1].text, /localhost/);
  await act(1, "Copia indirizzo locale");
  await settle(); await settle();
  assert.equal(w.copied[1], "localhost:7002");

  await tab.stopTunnel([...tab.runningTunnels.keys()][0]);
  w.terminal.activate(tab);
  assert.doesNotMatch(rows()[0].text, /localhost/);
  assert.match(rows()[1].text, /localhost:7002/);
  await act(0, "Copia indirizzo locale");
  await settle(); await settle();
  assert.deepEqual([w.count("tunnel_start"), w.copied[2]], [3, "localhost:7003"]);
  assert.match(rows()[0].text, /localhost:7003/);
});

// ---- controllo del server ----

test("il controllo si propone solo per le connessioni salvate", async (t) => {
  for (const id of ["s", ""]) {
    const { tab } = await dashboard(id);
    t.after(() => tab.dispose());
    assert.equal(!!button(tab.el, "Controlla…"), !!id);
  }
  // Della finestra serve solo il menu: il resto è finto, e dopo può fermarsi.
  const extras = [];
  const w = world();
  const stub = () => new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => "" : k === Symbol.iterator ? () => [][Symbol.iterator]() : k === "then" ? undefined : stub()), apply: () => stub(), construct: () => stub(), set: () => true });
  try { load("main", { ...w.deps, "./sessions": { menuExtras: extras }, "./keep": { keptOf: () => null }, "./terminal": w.terminal }, stub); } catch { /* oltre il menu */ }
  assert.equal(extras.length, 1);
  const names = (id) => extras[0]({ id }).map((x) => x[0]);
  assert.ok(names("s").includes("Controllo del server"));
  assert.ok(!names("").includes("Controllo del server"));
  assert.ok(names("").includes("Cruscotto del server"));
});
