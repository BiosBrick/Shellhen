// Quanto sono buone le guide scritte dal modello vero: `npm run guide -- <modello.gguf> [--cpu]`.
// Le registrazioni di prove/guida/registrazioni.json sono inventate. La guida la scrive la stessa funzione dell'app.
// Scrive i risultati in prove/guida/risultati.json; con --cpu in risultati-cpu.json, per il confronto.
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { chosen, conditions, modules, seconds, start } from "./modello.mjs";

const file = (name) => new URL(`../prove/guida/${name}`, import.meta.url);
export const recordings = JSON.parse(readFileSync(file("registrazioni.json"), "utf8"));

/** Come la salverebbe l'app: segreti coperti, comandi falliti esclusi. */
export const recorded = (c, mask) => ({
  id: c.id, name: c.richiesta, where: "prova", at: 0,
  acts: mask(c.atti.map((a) => ({ cmd: a.cmd, code: a.code, out: a.out, at: 0, keep: a.code === 0, ...(/\bnano\b/.test(a.cmd) && { full: true }) }))).acts,
});

const has = (said, groups) => groups.every((g) => g.some((w) => said.includes(w)));
const FOREIGN = /\b(the|this|with|command|file is|server is|you|and)\b/i;

/** Ciò che si può controllare da soli: solo quello che scrive il modello, non i comandi, che mette il programma. */
export function judge(c, guide) {
  const want = c.atti.filter((a) => a.code === 0);
  const steps = want.map((a, i) => {
    const s = guide.steps[i] ?? { title: "", text: "", cmd: "", check: null };
    const said = `${s.title} ${s.text}`.toLowerCase();
    return {
      cmd: s.cmd, titolo: s.title, testo: s.text,
      tipo: s.check === (a.tipo === "controllo"), parole: !!s.title && has(said, a.dice),
      breve: !!s.title && s.title.split(/\s+/).length <= 6, lingua: !!s.text && !FOREIGN.test(said),
    };
  });
  const top = `${guide.title} ${guide.goal}`.toLowerCase();
  const all = `${top} ${steps.map((s) => `${s.titolo} ${s.testo}`).join(" ")}`.toLowerCase();
  return {
    titolo: guide.title, obiettivo: guide.goal, tema: has(top, c.tema),
    segreto: !!c.segreto && all.includes(c.segreto), passi: steps,
  };
}

async function main() {
  const what = chosen("guide");
  let engine;
  // La funzione vera chiede al motore in Rust: qui la domanda va allo stesso motore AI, sul suo socket.
  const app = await modules(async (cmd, args) => (cmd === "ai_ask" ? engine.ask(args.body) : null));
  try {
    const { write } = await app.load("guides");
    const { mask } = await app.load("tape");
    engine = await start(what);
    const rows = [];
    for (const c of recordings) {
      const at = Date.now();
      const guide = await write(recorded(c, mask), c.richiesta, () => {});
      const row = { id: c.id, secondi: seconds(at), ...judge(c, guide) };
      rows.push(row);
      console.log(`${String(row.secondi).padStart(5)} s  ${c.id}: ${row.passi.filter((s) => s.tipo && s.parole).length} passi giusti su ${row.passi.length}`);
    }
    const steps = rows.flatMap((r) => r.passi);
    const count = (k) => steps.filter((s) => s[k]).length;
    const total = { passi: steps.length, tipo: count("tipo"), parole: count("parole"), breve: count("breve"), lingua: count("lingua") };
    writeFileSync(file(what.cpu ? "risultati-cpu.json" : "risultati.json"), `${JSON.stringify({ ...conditions(what), ...engine.speed(), ...total, guide: rows }, null, 1)}\n`);
    console.log(total, '\nRileggi le guide e aggiungi "giudizio" e "nota" a ogni passo (vedi docs/qualita-ai.md).');
  } finally {
    engine?.close();
    await app.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
