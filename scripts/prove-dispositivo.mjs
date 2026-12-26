// La creazione di una chiave in un dispositivo di sicurezza, con una pagina e un motore finti:
// quando si dice di toccarlo, che cosa fa Annulla, che cosa si propone alla fine.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

class El {
  kids = []; open = false;
  constructor(tag) { this.tag = tag; }
  get textContent() { return this.kids.map((k) => k.textContent ?? k).join(""); }
  set textContent(t) { this.kids = [t]; }
  append(...all) { for (const k of all) { if (k instanceof El) k.parent = this; this.kids.push(k); } }
  replaceChildren(...all) { this.kids = []; this.append(...all); }
  remove() { this.parent.kids = this.parent.kids.filter((k) => k !== this); }
  all(tag) { return this.kids.filter((k) => k instanceof El).flatMap((k) => [...(k.tag === tag ? [k] : []), ...k.all(tag)]); }
  showModal() { this.open = true; }
  close() { if (this.open) { this.open = false; this.onclose(); } }
  focus() {}
}
const h = (tag, props = {}, ...kids) => { const e = Object.assign(new El(tag), props); e.append(...kids.filter(Boolean)); return e; };
const tr = (s, ...v) => (typeof s === "string" ? s : s.reduce((a, p, i) => a + v[i - 1] + p));
const soon = () => new Promise((r) => setTimeout(r, 5));
const code = ts.transpile(readFileSync(new URL("../src/tools.ts", import.meta.url), "utf8"), { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });

/** La vista Chiavi; `check` è ciò che dice il motore prima di cominciare, `form` ciò che scrive la persona. */
async function page({ check, form = {}, tabs = [] } = {}) {
  const body = new El("body"), calls = [], said = [], toasts = [], dialogs = [], ended = [];
  Object.assign(globalThis, { document: { body, activeElement: null }, dispatchEvent: (e) => ended.push([e.type, e.detail]) });
  let view, end;
  const otherConns = new Set();
  const made = { name: "id_sk", kind: "sk-ssh-ed25519@openssh.com", fingerprint: "SHA256:x", public: "sk-ssh-ed25519@openssh.com AAAA" };
  const invoke = async (cmd, args) => {
    calls.push([cmd, args]);
    if (cmd === "device_key_check" && check) throw check;
    if (cmd === "keys_list") return [made];
    if (cmd === "device_key_create") return new Promise((ok, no) => { end = (e) => (e ? no(e) : ok()); });
    if (cmd === "fleet_cancel") end("Interrotto");
  };
  const deps = {
    "@tauri-apps/api/core": { invoke, Channel: class {} },
    "./api": { isSsh: () => true, uid: () => "u1" },
    "./terminal": { openView: (_, make) => { view = make(); }, tabs, otherConns },
    "./access": { announce: (t) => said.push(t) },
    "./trouble": { askHelp: (p) => said.push(`aiuto ${p}`) },
    "./i18n": { tr },
    "./ui": {
      h, icon: () => new El("svg"), toast: (t, _, action) => toasts.push([t, action]), fail: (e) => toasts.push([String(e)]),
      dialog: async (o) => { dialogs.push(o); return o.fields[0].name === "conn" ? { conn: "c1" } : { name: " id_sk ", kind: "ed25519", a: "frase", b: "frase", ...form }; },
    },
  };
  const out = {};
  new Function("exports", "require", code)(out, (k) => deps[k] ?? {});
  out.openKeys();
  view.el.all("button").find((b) => b.textContent === "Chiave in un dispositivo…").onclick();
  await soon();
  return { body, calls, said, toasts, dialogs, ended, otherConns, finish: async (e) => { end(e); await soon(); }, of: (c) => calls.filter(([n]) => n === c).map(([, a]) => a) };
}

test("se il computer non può si sa prima di scrivere qualcosa", async () => {
  const p = await page({ check: "manca" });
  assert.deepEqual([p.toasts, p.dialogs, p.of("device_key_create")], [[["manca"]], [], []]);
});

test("due passphrase diverse non arrivano al dispositivo", async () => {
  const p = await page({ form: { b: "altra" } });
  assert.deepEqual([p.toasts, p.of("device_key_create")], [[["Le passphrase non coincidono"]], []]);
});

test("dice quando toccare, e alla fine propone di installarla", async () => {
  const p = await page({ tabs: [{ session: {}, connected: true, live: true, connId: "c1", title: "web" }] });
  const [{ touch, ...sent }] = p.of("device_key_create");
  assert.deepEqual(sent, { runId: "u1", name: "id_sk", kind: "ed25519", passphrase: "frase" });
  // La domanda sul PIN arriva solo a chi è in questo elenco.
  assert.ok(p.otherConns.has("u1"));
  const title = () => p.body.all("h2")[0].textContent;
  assert.equal(title(), "Parlo con il dispositivo…");
  touch.onmessage(true);
  assert.equal(title(), "Tocca il dispositivo di sicurezza");
  assert.match(p.said[0], /Tocca il dispositivo/);
  touch.onmessage(false);
  assert.equal(title(), "Parlo con il dispositivo…");
  await p.finish();
  assert.deepEqual([p.body.kids, p.otherConns.size, p.of("fleet_cancel"), p.ended], [[], 0, [], [["conn-ended", "u1"]]]);
  assert.match(p.toasts[0][0], /^Chiave creata/);
  p.toasts[0][1][1]();
  assert.equal(p.said.at(-1), "aiuto security-key");
  assert.deepEqual(p.of("key_install"), [{ connId: "c1", public: "sk-ssh-ed25519@openssh.com AAAA" }]);
});

test("Annulla ferma il motore, e non è un errore", async () => {
  const p = await page();
  p.body.all("button")[0].onclick();
  await soon();
  assert.deepEqual([p.of("fleet_cancel"), p.toasts, p.body.kids, p.otherConns.size], [[{ runId: "u1" }], [], [], 0]);
});

test("un errore si vede, e la finestra se ne va", async () => {
  const p = await page();
  await p.finish("Nessun dispositivo");
  assert.deepEqual([p.toasts, p.body.kids, p.of("fleet_cancel"), p.of("key_install")], [[["Nessun dispositivo"]], [], [], []]);
});
