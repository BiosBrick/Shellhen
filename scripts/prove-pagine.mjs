// Prove delle pagine con campi e pulsanti: ciò che si scrive o si sceglie resta, anche mentre altro si aggiorna.
//   npm run prove:unita
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

// ---- il minimo di una pagina ----

class El extends EventTarget {
  kids = []; attrs = {}; dataset = {}; style = { setProperty() {} }; value = ""; parentElement = null; classList = { add() {}, remove() {}, toggle() {} };
  className = ""; title = ""; type = ""; tabIndex = -1; hidden = false; disabled = false; checked = false; required = false; placeholder = ""; onclick = null; onchange = null; oninput = null; selectedIndex = 0;
  constructor(tag) { super(); this.tag = tag; if (tag === "input" || tag === "textarea") this.selectionStart = this.selectionEnd = 0; }
  get children() { return this.kids.filter((k) => k instanceof El); }
  get options() { return this.children; }
  get selectedOptions() { return this.children.filter((o) => o.value === this.value); }
  get childElementCount() { return this.children.length; }
  get firstElementChild() { return this.children[0]; }
  get nextElementSibling() { const all = this.parentElement?.children ?? []; return all[all.indexOf(this) + 1] ?? null; }
  get isConnected() { return this === body || !!this.parentElement?.isConnected; }
  get textContent() { return this.kids.map((k) => (k instanceof El ? k.textContent : k)).join(""); }
  set textContent(t) { this.replaceChildren(t); }
  setAttribute(k, v) { if (k.startsWith("data-")) this.dataset[k.slice(5)] = v; else this.attrs[k] = v; }
  removeAttribute(k) { delete this.attrs[k]; }
  hasAttribute(k) { return k in this.attrs; }
  append(...all) { this.put(this.kids.length, all); }
  prepend(...all) { this.put(0, all); }
  after(...all) { const p = this.parentElement; for (const k of all) k.remove?.(); p.put(p.kids.indexOf(this) + 1, all); }
  put(at, all) { for (const k of all) if (k instanceof El) { k.remove(); k.parentElement = this; } this.kids.splice(at, 0, ...all); }
  replaceChildren(...all) { for (const k of this.children) k.remove(); this.kids = []; this.append(...all); }
  remove() {
    if (this.contains(document.activeElement)) document.activeElement = body;
    if (this.parentElement) this.parentElement.kids = this.parentElement.kids.filter((k) => k !== this);
    this.parentElement = null;
  }
  contains(x) { for (; x; x = x.parentElement) if (x === this) return true; return false; }
  /** Bastano nomi, classi e attributi semplici. */
  matches(list) {
    return list.split(",").some((s) => {
      const m = /^(\w*)(?:\.(\w+))?(?:\[([\w-]+)(?:="(.*)")?\])?(?::not\(:disabled\))?$/.exec(s.trim());
      if (!m || !(m[1] || m[2] || m[3])) return false;
      const v = m[3]?.startsWith("data-") ? this.dataset[m[3].slice(5)] : m[3] === "tabindex" ? undefined : this.attrs[m[3]];
      return (!m[1] || m[1] === this.tag) && (!m[2] || this.className.split(" ").includes(m[2])) && (!m[3] || (v !== undefined && (m[4] === undefined || String(v) === m[4])));
    });
  }
  closest(s) { for (let x = this; x; x = x.parentElement) if (x.matches(s)) return x; return null; }
  querySelectorAll(s) { return this.children.flatMap((k) => [...(k.matches(s) ? [k] : []), ...k.querySelectorAll(s)]); }
  querySelector(s) { return this.querySelectorAll(s)[0] ?? null; }
  getClientRects() { return this.isConnected && !this.hidden ? [{}] : []; }
  getBoundingClientRect() { return { top: 0 }; }
  focus() { if (this.isConnected) document.activeElement = this; }
  setSelectionRange(a, b) { [this.selectionStart, this.selectionEnd] = [a, b]; }
  checkValidity() { return true; }
  setCustomValidity() {}
  getContext() { return null; }
  showModal() {}
  close() { this.onclose({ target: this }); }
}
const body = new El("body");
const page = new EventTarget();
Object.assign(globalThis, {
  document: { body, activeElement: body, createElement: (t) => new El(t), createElementNS: (_, t) => new El(t), querySelector: (s) => body.querySelector(s), querySelectorAll: (s) => body.querySelectorAll(s) },
  CSS: { escape: (s) => s }, matchMedia: () => ({ matches: false }), localStorage: {}, requestAnimationFrame: (f) => setTimeout(f), HTMLInputElement: El, innerWidth: 1000, innerHeight: 1000,
  addEventListener: page.addEventListener.bind(page), removeEventListener: page.removeEventListener.bind(page), dispatchEvent: page.dispatchEvent.bind(page),
});
globalThis.window ??= globalThis;
Object.defineProperty(globalThis, "navigator", { value: { userAgent: "node", platform: "", language: "it" }, configurable: true });

const read = (name) => readFileSync(new URL(`../src/${name}.ts`, import.meta.url), "utf8");
const load = (name, deps = {}) => {
  const out = {};
  new Function("exports", "require", ts.transpile(read(name), { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }))(out, (k) => deps[k] ?? {});
  return out;
};
const tr = (s, ...v) => (typeof s === "string" ? s : s.reduce((a, p, i) => a + v[i - 1] + p));
const i18n = { tr, engine: String, locale: "it" };
const access = load("access");
const ui = { ...load("ui", { "./trouble": { helpFor: () => null }, "./access": access, "./diary": { trace() {} }, "./i18n": i18n }), toast() {}, fail: (e) => { throw e; } };
const { h } = ui;
const api = load("api", { "./i18n": i18n, "./diary": { trace() {} } });
const settings = { folders: {} };
const defaults = load("defaults", { "./api": api, "./settings": { settings } });
const proxy = load("proxy", { "./api": api, "./i18n": i18n, "./defaults": defaults });
const soon = (ms = 5) => new Promise((ok) => setTimeout(ok, ms));
const button = (root, text) => root.querySelectorAll("button").find((b) => b.textContent === text || b.title === text);
const some = (more = {}) => new Proxy(more, { get: (o, k) => (k in o ? o[k] : () => h("div")) });
const say = (name) => dispatchEvent(new Event(name));

// ---- Guide ----

function guides(t, recording) {
  const ai = { phase: "loading", have: 1, total: 9 };
  const tape = { recordings: [recording], saved: [], review() {}, update: async (id, change, silent) => {
    tape.recordings = tape.recordings.map((r) => (r.id === id ? { ...r, ...change } : r));
    tape.saved.push(structuredClone(change));
    if (!silent) say("recordings");
  } };
  let view;
  load("guides", {
    "./access": access, "./ai": { ai, unfit: () => "" }, "./api": api, "./causes": {}, "./preferences": {}, "./risks": { risks: () => [] }, "./tape": tape, "./replay": {}, "./replay-text": {},
    "./terminal": { openView: (_, make) => { view = make({}); } }, "./ui": ui, "./i18n": i18n,
  }).openGuides();
  body.append(view.el);
  view.start();
  t.after(() => { view.dispose(); body.replaceChildren(); });
  const field = (name) => view.el.querySelector(`[aria-label="${name}"]`);
  const write = (el, v) => { el.focus(); el.value = v; el.setSelectionRange(2, 2); el.oninput(); };
  return { ai, tape, view, field, write };
}
const act = { cmd: "uptime", out: [], keep: true, at: 1 };
const taken = (more = {}) => ({ id: "r1", name: "Prova", where: "web", at: 1, acts: [act], ...more });
const written = () => ({ title: "Titolo", goal: "", by: "plain", made: 1, steps: [{ title: "Passo", text: "", cmd: "uptime", check: false, out: [] }] });

test("Guide: mentre il modello si scarica si può correggere una guida", async (t) => {
  const { tape, field, write } = guides(t, taken({ guide: written() }));
  const title = field("Titolo del passo");
  const same = (why) => {
    say("ai"); say("ai");
    assert.ok(field("Titolo del passo") === title && document.activeElement === title, why);
  };
  write(title, "Guarda il carico");
  same("prima del salvataggio");
  await soon(650);
  assert.equal(tape.saved.at(-1).guide.steps[0].title, "Guarda il carico");
  same("dopo il salvataggio");
  write(title, "Guarda il carico adesso");
  same("riprendendo a scrivere");
  await soon(650);
  assert.equal(tape.saved.at(-1).guide.steps[0].title, "Guarda il carico adesso");
});

test("Guide: se la pagina si ridisegna restano il testo, il cursore e la tastiera", async (t) => {
  const { ai, tape, field, write } = guides(t, taken({ guide: written() }));
  const old = field("Titolo del passo");
  write(old, "Non ancora salvato");
  // Da un'altra finestra arrivano comandi nuovi.
  tape.recordings = [{ ...tape.recordings[0], acts: [act, act], guide: written() }];
  say("recordings");
  const now = field("Titolo del passo");
  assert.ok(now !== old && document.activeElement === now);
  assert.deepEqual([now.value, now.selectionStart], ["Non ancora salvato", 2]);
  await soon(650);
  assert.equal(tape.saved.at(-1).guide.steps[0].title, "Non ancora salvato");
  assert.equal(ai.phase, "loading");
});

test("Guide: la richiesta scritta resta, anche quando il modello è pronto", (t) => {
  const { ai, view, field, write } = guides(t, taken());
  const wish = field("Che guida ti serve?");
  assert.equal(wish.value, "Prova");
  write(wish, "Per un collega");
  say("ai"); say("ai"); say("guides"); view.focus();
  assert.ok(field("Che guida ti serve?") === wish && document.activeElement === wish);
  ai.phase = "ready";
  say("ai");
  const now = field("Che guida ti serve?");
  assert.ok(button(view.el, "Scrivi la guida"));
  assert.deepEqual([now.value, now.selectionStart, document.activeElement === now], ["Per un collega", 2, true]);
});

test("Guide: una guida nuova si vede subito, e un'altra registrazione anche", async (t) => {
  const { tape, view, field } = guides(t, taken());
  await tape.update("r1", { guide: written() });
  assert.equal(field("Titolo della guida").value, "Titolo");
  tape.recordings = [...tape.recordings, taken({ id: "r2", name: "Seconda" })];
  say("recordings");
  view.el.querySelectorAll("button").find((b) => b.dataset.key === "r2").onclick();
  assert.equal(field("Che guida ti serve?").value, "Seconda");
});

// ---- Impostazioni ----

test("Impostazioni: durante lo scaricamento Pausa resta lo stesso pulsante", async (t) => {
  const ai = { phase: "loading", have: 10, total: 100 };
  const theme = new Proxy({}, { get: () => "#000" });
  const all = { ...load("settings", { "./i18n": i18n }).DEFAULT_SETTINGS };
  const asked = [];
  let view;
  load("preferences", {
    "@tauri-apps/api/app": { getVersion: async () => "1" }, "@tauri-apps/api/core": { invoke: async (cmd) => ({ history_usage: 0, past_usage: [0, 0] })[cmd] }, "./api": { bytes: String, explain: String, isMac: true },
    "./ai": some({ ai, speed: 0, unfit: () => "", pace: () => "", measured: () => true }), "./backup": some({ KINDS: {} }), "./colors": { colorTools: () => ({ el: h("div"), reload() {} }) }, "./keyboard": { shortcutList: () => ({ el: h("div"), reload() {}, stop() {} }) },
    "./remember": { flushDiary: async () => {} }, "./words": { wordList: () => ({ el: h("div"), reload() {} }) }, "./shortcuts": { shown: String }, "./sessions": { folders: () => [] }, "./shells": { loadShells: async () => {}, shells: [], sameShell: () => false, shellName: String },
    "./settings": { ACCENTS: {}, allSchemes: () => [], DEFAULT_SETTINGS: all, flushSettings: async () => {}, isLight: () => false, lightTerminal: () => false, SCHEMES: { giorno: { theme }, notte: { theme } }, settings: all, terminalFont: () => "", terminalTheme: () => theme },
    "./terminal": { applySettings() {}, openView: (_, make) => { view = make({ changed() {} }); } }, "./tools": some(), "./trouble": some(), "./report": some(), "./closing": some(), "./updates": some({ updateState: () => "", updateNews: () => null }), "./secrets": { vaultRows: () => ({ rows: [], dispose() {} }) },
    "./ui": { ...ui, confirm: async (_, text) => { asked.push(text); return false; } }, "./i18n": { ...i18n, LANGUAGES: [] },
  }).openSettings();
  body.append(view.el);
  t.after(() => { view.dispose(); body.replaceChildren(); });
  await soon();
  const box = view.el.querySelector(".model");
  const bar = () => box.querySelector(".meter").children[0].style.width;
  const pause = button(box, "Pausa");
  pause.focus();
  for (const have of [20, 30]) { ai.have = have; say("ai"); }
  assert.ok(button(box, "Pausa") === pause && document.activeElement === pause);
  assert.match(box.textContent, /30 di 100/);
  assert.equal(bar(), "30%");
  // Cambiato lo stato cambiano i pulsanti.
  ai.phase = "paused";
  say("ai");
  assert.ok(!button(box, "Pausa") && button(box, "Riprendi"));
  ai.have = 40;
  say("ai");
  button(box, "Elimina").onclick();
  await soon();
  assert.match(asked[0], /Liberi 40\./);
});

// ---- Modifica connessione ----

function editing(t, s) {
  const sent = [];
  const sessions = { ago: String, allSessions: () => [], allTags: () => [], cleanFolder: (x) => x, folders: () => [], parseTags: () => [], tone: () => "", usage: {}, saveSession: async (x) => { sent.push(x); return x; } };
  load("editor", {
    "./api": api, "./i18n": i18n, "./ui": ui, "./defaults": defaults, "./proxy": proxy, "./sessions": sessions, "./identity": { wayOf: () => "" }, "./rdp-keys": { LAYOUTS: [] }, "./settings": { allSchemes: () => [] },
    "./secrets": { managerPicker: () => ({ el: h("div"), given: () => false, dirty: () => false, save: async () => {} }), savedNote: () => "" },
    "./wizard": { BAUDS: [9600], field: (text, input) => h("label", {}, h("span", {}, text), input), portPicker: () => ({ el: h("div"), value: "" }), tester: () => ({ el: h("div"), say() {}, paint() {} }) },
  }).editSession({ ...api.emptySession(), id: "1", host: "web", user: "root", ...s });
  const d = body.querySelector("dialog"), form = d.querySelector("form");
  t.after(() => d.remove());
  const input = (name) => form.querySelectorAll("label").find((l) => l.children[0].textContent === name).children[1];
  return {
    input,
    write(text) { input("Indirizzo").value = text; input("Indirizzo").onchange(); },
    kind(v) { for (const i of form.querySelectorAll("input")) if (i.type === "radio" && ["ssh", "ftp", "webdav", "s3", "vnc", "rdp", "telnet", "serial"].includes(i.value)) i.checked = i.value === v; form.oninput(); },
    safe(v) { input("Connessione protetta").value = v; form.oninput(); },
    async send() { await form.onsubmit({ preventDefault() {}, submitter: null }); const { protocol, port, user, host } = sent.at(-1); return [protocol, port, user, host]; },
  };
}

test("Modifica connessione: l'indirizzo cambia tipo e porta solo se li contiene", async (t) => {
  for (const [s, text, want] of [
    [{ port: 2222 }, "deploy@h", ["ssh", 2222, "deploy", "h"]],
    [{ port: 2222 }, "deploy@h:2200", ["ssh", 2200, "deploy", "h"]],
    [{ port: 2222 }, "ssh -p 2200 a@h", ["ssh", 2200, "a", "h"]],
    [{ port: 2222 }, "a@h:22", ["ssh", 22, "a", "h"]],
    [{ protocol: "rdp", port: 3389 }, "anna@h", ["rdp", 3389, "anna", "h"]],
    [{ protocol: "rdp", port: 3389 }, "anna@h:3390", ["rdp", 3390, "anna", "h"]],
    [{ protocol: "ftp", port: 21 }, "anna@h", ["ftp", 21, "anna", "h"]],
    [{ protocol: "rdp", port: 3389 }, "ssh -p 2200 a@h", ["ssh", 2200, "a", "h"]],
    [{ protocol: "rdp", port: 3390 }, "ssh a@h", ["ssh", 22, "a", "h"]],
    [{ port: 2222 }, "vnc://h", ["vnc", 5900, "root", "h"]],
    [{ port: 22 }, "ftp://h:22", ["ftp", 22, "root", "h"]],
    [{ port: 2222 }, "a@web-p2", ["ssh", 2222, "a", "web-p2"]],
  ]) {
    const w = editing(t, s);
    w.write(text);
    assert.deepEqual(await w.send(), want, `${s.protocol ?? "ssh"} ${s.port}, ${text}`);
  }
});

test("un nome che contiene -p seguito da un numero resta un nome", () => {
  const read = (t) => { const s = api.parseTarget(t); return s && [s.user, s.host, s.port]; };
  assert.deepEqual(read("deploy@web-p2"), ["deploy", "web-p2", 22]);
  assert.deepEqual(read("deploy@web-p2.example.com:2200"), ["deploy", "web-p2.example.com", 2200]);
  for (const t of ["ssh -p 2200 a@h", "ssh -p2200 a@h", "a@h -p 2200", "-p 2200 a@h"]) assert.deepEqual(read(t), ["a", "h", 2200], t);
});

test("Modifica connessione: con un altro tipo vale la sua porta abituale", async (t) => {
  for (const [s, change, want] of [
    [{ port: 22 }, (w) => w.kind("rdp"), 3389],
    [{ port: 2222 }, (w) => w.kind("rdp"), 2222],
    [{ protocol: "ftp", port: 21 }, (w) => w.safe("implicit"), 990],
    [{ protocol: "webdav", port: 443 }, (w) => w.safe("none"), 80],
    [{ port: 22 }, (w) => w.kind("ssh"), 22],
  ]) {
    const w = editing(t, s);
    change(w);
    assert.equal((await w.send())[1], want, JSON.stringify(s));
  }
});

// ---- valori della cartella ----

test("Valori della cartella: una porta impossibile non si salva, e il resto rimane scritto", async (t) => {
  settings.folders = {};
  t.after(() => { settings.folders = {}; });
  const good = { identity: "", jump: "b", env: "prod", color: "", kind: "socks5", host: "p.lan", user: "", command: "" };
  const answers = ["80800", "-1", "1080"].map((port) => ({ ...good, port }));
  const seen = [];
  const { editFolder } = load("identity", {
    "./api": api, "./defaults": { ...defaults, catalog: { sessions: [], identities: [] }, pinned: () => [] }, "./i18n": i18n, "./proxy": proxy, "./settings": { settings, flushSettings: async () => {} }, "./sessions": { reload: async () => {} },
    "./ui": { ...ui, dialog: async (o) => { seen.push([o.message, Object.fromEntries(o.fields.map((f) => [f.name, f.value])), settings.folders.A]); return answers.shift(); } },
  });
  await editFolder("A");
  assert.equal(seen.length, 3);
  for (const [i, port] of [[1, "80800"], [2, "-1"]]) {
    assert.match(seen[i][0], /^La porta va da 1 a 65535\n/);
    assert.deepEqual(seen[i].slice(1), [{ ...good, port }, undefined]);
  }
  assert.deepEqual([settings.folders.A.proxy.port, settings.folders.A.jump, settings.folders.A.env], [1080, "b", "prod"]);
  // Senza un indirizzo di rete la porta non conta.
  answers.push({ ...good, kind: "", port: "80800" });
  await editFolder("A");
  assert.deepEqual(settings.folders.A, { jump: "b", env: "prod" });
});

// ---- gli stessi dati su più computer ----

test("Dati su più computer: \"Anche le password\" resta accesa dopo un errore", async () => {
  const word = "quattro parole a caso";
  const answers = [{ kind: "folder", folder: "/x" }, { word, again: "altro", passwords: "1" }, { word, again: word, passwords: "1" }, { word, again: word, passwords: "1" }];
  const seen = [], sent = [];
  let tries = 0;
  const invoke = async (cmd, a) => {
    if (cmd === "devices_start") { sent.push(a.passwords); if (!tries++) throw "Il server non risponde"; }
    // Da qui in poi la prova è finita.
    if (cmd === "devices_sync") throw "basta";
    return cmd === "devices_find" ? false : null;
  };
  const { openDevices } = load("devices", {
    "@tauri-apps/api/core": { invoke }, "./api": api, "./defaults": { catalog: { sessions: [] } }, "./i18n": i18n, "./settings": { flushSettings: async () => {} }, "./terminal": { otherConns: new Set() },
    "./ui": { ...ui, dialog: async (o) => { const f = o.fields.find((x) => x.name === "passwords"); if (f) seen.push(!!f.value); return answers.shift(); } },
  });
  await openDevices().catch((e) => assert.equal(e, "basta"));
  assert.deepEqual([seen, sent], [[false, true, true], [true, true]]);
});

// ---- Home ----

test("Le tue connessioni: eliminate tutte, la selezione finisce", async (t) => {
  const s = (id) => ({ ...api.emptySession(), id, host: `${id}.lan`, user: "a" });
  let all = [s("1"), s("2")];
  const opened = [], changeHooks = [];
  const { home } = load("home", {
    "./access": access, "./api": api, "./defaults": defaults, "./agents": {}, "./identity": { suggestion: () => null }, "./keep": { keepHooks: [], keptOf: () => 0 }, "./rows": { lazily: () => (_, __, draw) => draw() }, "./ui": ui, "./proxy": proxy, "./i18n": i18n,
    "./sessions": { ago: String, allSessions: () => all, allTags: () => [], changeHooks, haystack: () => "", tone: () => "", usage: {}, removeSessions: async () => { all = []; changeHooks.forEach((f) => f()); } },
    "./terminal": { openHooks: [], openSession: (x) => opened.push(x.id) }, "./wizard": { GOALS: [], tiles: () => h("div") }, "./updates": { updateCard: () => null },
  });
  body.append(home);
  t.after(() => home.remove());
  changeHooks.forEach((f) => f());
  const bulk = home.querySelector(".bulk");
  button(home, "Seleziona").onclick();
  assert.equal(bulk.hidden, false);
  button(home, "Seleziona tutte").onclick();
  await button(home, "Elimina…").onclick();
  await soon();
  assert.equal(bulk.hidden, true);
  all = [s("3")];
  changeHooks.forEach((f) => f());
  home.querySelector(".conn").onclick();
  assert.deepEqual([opened, button(home, "Seleziona").hidden], [["3"], false]);
});

// ---- testi ----

test("in inglese i messaggi chiamano la sezione Accesso con il suo nome", () => {
  const { UI, ENGINE } = load("en");
  const all = Object.entries({ ...UI, ...ENGINE }).filter(([k]) => /\b(in|Modifica,) Accesso\b|si cambia lì\. Accesso,/.test(k));
  assert.ok(all.length > 5);
  for (const [k, v] of all) assert.ok(v.includes(UI.Accesso), k);
});
