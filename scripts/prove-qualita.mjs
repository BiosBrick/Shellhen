// La misura del modello vero: qui non serve averlo. Si prova che il metodo distingue una guida buona
// da una cattiva, e che i numeri scritti nei documenti sono quelli dei risultati salvati.
//   npm run prove:unita
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { judge, recorded, recordings } from "./guide.mjs";
import { modules } from "./modello.mjs";

const json = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
const count = (list, k) => list.filter((x) => x.giudizio === k).length;

/** Un modello finto, che risponde nella forma chiesta. */
const asked = [];
let reply;
const app = await modules(async (cmd, { body } = {}) => {
  if (cmd !== "ai_ask") return null;
  asked.push(body);
  const { comandi } = body.response_format.json_schema.schema.properties;
  return JSON.stringify(comandi ? { comandi: Object.fromEntries(comandi.required.map((n) => [n, reply])) } : { titolo: "Pubblicare un sito", obiettivo: "Un sito con nginx." });
});
after(() => app.close());
const { write } = await app.load("guides");
const { mask } = await app.load("tape");

test("le registrazioni passano dalla funzione vera, coperte e senza i comandi falliti", async () => {
  reply = { effetto: "Mostra la password.", tipo: "passo", titolo: "Un passo" };
  for (const c of recordings) {
    asked.length = 0;
    const guide = await write(recorded(c, mask), c.richiesta, () => {});
    const good = c.atti.filter((a) => a.code === 0);
    assert.equal(guide.steps.length, good.length);
    // Otto comandi alla volta, e alla fine il titolo.
    assert.equal(asked.length, Math.ceil(good.length / 8) + 1);
    const sent = asked.flatMap((b) => b.messages.map((m) => m.content)).join("\n");
    assert.ok(sent.includes(c.richiesta));
    if (c.segreto) assert.ok(!sent.includes(c.segreto) && !JSON.stringify(guide).includes(c.segreto) && sent.includes("‹segreto›"));
    for (const a of good) assert.ok(["passo", "controllo"].includes(a.tipo) && a.dice.length, a.cmd);
  }
});

test("il controllo automatico distingue una guida buona da una cattiva", () => {
  const c = recordings.find((x) => x.id === "sito-nginx");
  const good = c.atti.filter((a) => a.code === 0);
  const make = (step) => judge(c, { title: "Un sito con nginx", goal: "", steps: good.map((a) => ({ cmd: a.cmd, ...step(a) })) });
  const fine = make((a) => ({ title: "Un passo", text: a.dice.map((g) => g[0]).join(" "), check: a.tipo === "controllo" }));
  assert.ok(fine.tema && fine.passi.every((s) => s.tipo && s.parole && s.breve && s.lingua));
  const wrong = make((a) => ({ title: "Un titolo che ha davvero troppe parole", text: "This command does the thing", check: a.tipo !== "controllo" }));
  assert.ok(wrong.passi.every((s) => !s.tipo && !s.parole && !s.breve && !s.lingua));
  assert.ok(judge(c, { title: "", goal: "", steps: [] }).passi.every((s) => !s.tipo && !s.parole && !s.lingua));
});

test("ogni risposta salvata è stata riletta, e i documenti riportano quei numeri", () => {
  const errors = json("prove/spiega/risultati.json");
  assert.deepEqual(errors.casi.map((c) => c.id), json("prove/spiega/errori.json").map((c) => c.id));
  const [steps, slow] = ["risultati", "risultati-cpu"].map((name) => {
    const { guide } = json(`prove/guida/${name}.json`);
    assert.deepEqual(guide.map((g) => [g.id, g.passi.length]), recordings.map((c) => [c.id, c.atti.filter((a) => a.code === 0).length]));
    return guide.flatMap((g) => g.passi);
  });
  // Chi non è promosso ha scritto accanto il perché.
  for (const c of errors.casi) assert.ok(c.giudizio === "utile" || (["in parte", "no"].includes(c.giudizio) && c.nota), c.id);
  for (const s of [...steps, ...slow]) assert.ok(s.giudizio === "buono" || (["impreciso", "sbagliato"].includes(s.giudizio) && s.nota), s.cmd);
  const table = [
    ["utile", "in parte", "no"].map((k) => count(errors.casi, k)), ["buono", "impreciso", "sbagliato"].map((k) => count(steps, k)),
  ];
  for (const doc of ["docs/qualita-ai.md", "docs/ai-quality.md"]) {
    const text = readFileSync(new URL(`../${doc}`, import.meta.url), "utf8");
    const words = ["buono", "impreciso", "sbagliato"].map((k) => count(slow, k));
    assert.match(text, new RegExp(`: ${words[0]} (passi buoni|good steps), ${words[1]} [^,.]+ ${words[2]} (sbagliato|wrong)\\.`), doc);
    const rows = [...text.matchAll(/^\| [^|]+ \| (\d+) \| (\d+) \| (\d+) \| (\d+) \|\r?$/gm)].map((m) => m.slice(1).map(Number));
    assert.deepEqual(rows, table.map((r) => [r[0] + r[1] + r[2], ...r]), doc);
  }
  for (const f of ["README.md", "README.it.md"]) assert.match(readFileSync(new URL(`../${f}`, import.meta.url), "utf8"), new RegExp(`\\b${table[0][0]} (su|out of) ${errors.casi.length}\\b`), f);
});
