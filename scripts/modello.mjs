// Ciò che serve per misurare il modello vero: i moduli dell'app senza finestra e il motore acceso.
// Il motore ascolta soltanto su un socket in una cartella privata, come nell'app: mai sulla rete.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { request } from "node:http";
import { arch, cpus, platform, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));

/** I moduli dell'app caricati in Node. `invoke` fa le veci del motore in Rust. */
export async function modules(invoke = async () => null) {
  // Quel poco di pagina che i moduli toccano quando vengono caricati.
  const element = () => ({ style: {}, append() {}, appendChild: (x) => x, setAttribute() {}, remove() {}, matches: () => false, showPopover() {} });
  Object.assign(globalThis, {
    window: globalThis, self: globalThis, localStorage: { settings: JSON.stringify({ language: "it" }) },
    addEventListener() {}, removeEventListener() {}, dispatchEvent() {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
    document: { documentElement: {}, body: element(), createElement: element, createElementNS: element, querySelectorAll: () => [], addEventListener() {} },
    __TAURI_INTERNALS__: { invoke, transformCallback: () => 0, unregisterCallback() {} },
  });
  // Node 20 non ce l'ha; dal 21 esiste con la lingua del computer, ma qui i testi sono in italiano.
  Object.defineProperty(globalThis, "navigator", { value: { userAgent: "node", platform: "", language: "it" }, configurable: true });
  // Va caricato prima: così si accorge di non avere una finestra.
  await import("@xterm/xterm");
  const vite = await createServer({
    // Terminale e pagine hanno bisogno di una finestra vera, e per le domande al modello non servono.
    plugins: [{ name: "senza-pagine", enforce: "pre", load: (id) => (/\/src\/(terminal|preferences|replay)\.ts$/.test(id) ? "export {}" : null) }],
    configFile: false, root, logLevel: "error", appType: "custom", cacheDir: join(tmpdir(), "shellhen-prove"),
    server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true },
  });
  return { load: (f) => vite.ssrLoadModule(`/src/${f}.ts`), close: () => vite.close() };
}

/** Modello e modo di lavorare scritti dopo il comando: `<modello.gguf> [--cpu]`. */
export function chosen(command) {
  const model = process.argv.slice(2).find((a) => !a.startsWith("--"));
  const engine = join(root, "src-tauri", "engine", `shellhen-ai${platform() === "win32" ? ".exe" : ""}`);
  const stop = (why) => { console.error(why); process.exit(2); };
  if (!model || !existsSync(model) || !existsSync(engine)) stop(`Uso: npm run ${command} -- <modello.gguf> [--cpu]\nServono il modello scaricato e il motore (npm run motore).`);
  if (platform() === "win32") stop("Su Windows Node non sa aprire il canale privato del motore, e qui non si usa la rete: la misura va fatta su macOS o Linux.");
  return { engine, model, cpu: process.argv.includes("--cpu") };
}

/** Accende il motore con le stesse opzioni dell'app (power in ai.rs). `ask` prende la richiesta che farebbe l'app. */
export async function start({ engine, model, cpu }) {
  const dir = mkdtempSync(join(tmpdir(), "shn-"));
  const socketPath = join(dir, "ai.sock");
  const child = spawn(engine, ["-m", model, "--host", socketPath, "-c", "16384", "-np", "1", ...(cpu ? ["-ngl", "0", "--device", "none"] : ["-ngl", "99"]), "--offline", "--no-ui", "--no-slots", "--log-disable"], { stdio: "ignore" });
  const close = () => { child.kill("SIGKILL"); rmSync(dir, { recursive: true, force: true }); };
  process.on("exit", close);
  for (const s of ["SIGINT", "SIGTERM"]) process.once(s, () => process.exit(1));
  const call = (method, path, body) => new Promise((resolve, reject) => {
    const r = request({ socketPath, method, path, headers: { "Content-Type": "application/json" } }, (res) => {
      let all = "";
      res.setEncoding("utf8").on("data", (d) => { all += d; }).on("end", () => (res.statusCode === 200 ? resolve(all) : reject(new Error(`${res.statusCode} ${all}`))));
    });
    r.on("error", reject);
    r.end(body && JSON.stringify(body));
  });
  for (let i = 0; !(await call("GET", "/health").then(() => true, () => false)); i++) {
    if (child.exitCode !== null || child.signalCode || i > 1200) throw new Error("Il motore non è partito.");
    await new Promise((r) => setTimeout(r, 200));
  }
  const sum = { prompt_n: 0, prompt_ms: 0, predicted_n: 0, predicted_ms: 0 };
  const ask = async (body) => {
    // Con lo stesso seme la misura si può ripetere.
    const r = JSON.parse(await call("POST", "/v1/chat/completions", { ...body, stream: false, seed: 1 }));
    if (r.choices[0].finish_reason !== "stop") throw new Error("La risposta del modello è rimasta a metà");
    for (const k in sum) sum[k] += r.timings?.[k] ?? 0;
    return r.choices[0].message.content;
  };
  /** Pezzi di parola al secondo, letti e scritti. */
  const speed = () => ({ legge: Math.round((sum.prompt_n / sum.prompt_ms) * 1000), scrive: Math.round((sum.predicted_n / sum.predicted_ms) * 1000) });
  return { ask, speed, close };
}

/** Con che cosa si è misurato: va scritto accanto ai numeri. */
export const conditions = ({ model, cpu }) => ({
  modello: basename(model), giorno: new Date().toISOString().slice(0, 10), sistema: `${platform()} ${arch()}`, processore: cpus()[0]?.model.trim() ?? "?",
  scheda: !cpu && platform() === "darwin" && arch() === "arm64",
});

export const seconds = (from) => Math.round((Date.now() - from) / 100) / 10;
