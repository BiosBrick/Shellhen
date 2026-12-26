// Help pages and documents: links that work, complete translations, the same names as on screen.
//   npm run prove:unita
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { posix } from "node:path";
import test from "node:test";
import ts from "typescript";

// Links always use "/", on Windows too.
const { dirname, join } = posix;

const read = (path) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const load = (path, deps = {}) => {
  const out = {};
  new Function("exports", "require", "navigator", ts.transpile(read(path), { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true }))(out, (k) => deps[k] ?? {}, { userAgent: "" });
  return out;
};
const { parse, plain } = load("src/help-text.ts");
const { engineText, reader, translate } = load("src/translate.ts");
const en = load("src/en.ts");
const it = load("src/lingue/it.ts");
const ROOT = "docs/guide";
const names = (lang) => readdirSync(`${ROOT}/${lang}`).filter((n) => n.endsWith(".md")).sort();
const page = (lang, name) => parse(read(`${ROOT}/${lang}/${name}`));
/** All the lines of text of a block. */
const lines = (b) => (b.kind === "list" ? b.items : b.line ? [b.line] : []);
const pieces = (blocks, kind) => blocks.flatMap(lines).flat().filter((x) => x.kind === kind);
/** The skeleton of a page: what must stay the same when translating. */
const shape = (blocks) => blocks.map((b) => [b.kind, b.level, b.ordered, b.src, b.items?.length, lines(b).flat().filter((x) => x.kind === "link").map((x) => x.to)]);

test("ogni pagina c'è in tutte e due le lingue, con le stesse parti", () => {
  assert.deepEqual(names("en"), names("it"));
  for (const n of names("it")) assert.deepEqual(shape(page("en", n)), shape(page("it", n)), n);
});

test("ogni pagina ha un titolo ed è nell'indice con quel nome", () => {
  for (const lang of ["it", "en"]) {
    const index = pieces(page(lang, "index.md"), "link");
    assert.deepEqual(index.map((l) => l.to).sort(), names(lang).filter((n) => n !== "index.md"), lang);
    for (const n of names(lang)) {
      const blocks = page(lang, n);
      assert.deepEqual([blocks[0].kind, blocks[0].level], ["title", 1], n);
      assert.equal(blocks.filter((b) => b.kind === "title" && b.level === 1).length, 1, n);
      if (n !== "index.md") assert.equal(index.find((l) => l.to === n).text, plain(blocks[0].line), `${lang}/${n}`);
    }
  }
});

test("i nomi in grassetto sono quelli dell'app, nella lingua della pagina", () => {
  for (const n of names("it")) {
    const [a, b] = ["it", "en"].map((l) => pieces(page(l, n), "strong").map((x) => x.text));
    a.forEach((t, i) => {
      assert.ok(t in en.UI, `${n}: "${t}" non è un testo dell'app`);
      assert.equal(b[i], en.UI[t], n);
    });
    assert.equal(b.length, a.length, n);
  }
});

test("immagini: ci sono, hanno una descrizione e servono tutte", () => {
  for (const lang of ["it", "en"]) {
    const used = names(lang).flatMap((n) => page(lang, n)).filter((b) => b.kind === "image");
    for (const b of used) assert.ok(b.alt.length > 20, b.src);
    assert.deepEqual(used.map((b) => b.src).sort(), readdirSync(`${ROOT}/${lang}`).filter((n) => !n.endsWith(".md")).sort(), `${lang}: npm run immagini`);
  }
});

test("il testo si legge uguale nell'app, su GitHub e su Pages", () => {
  for (const lang of ["it", "en"]) for (const n of names(lang)) {
    const text = read(`${ROOT}/${lang}/${n}`);
    // Pages reads double braces as instructions.
    assert.doesNotMatch(text, /\{\{|\{%/, n);
    // What the app's reader does not know would be shown as written.
    for (const b of parse(text)) for (const l of lines(b)) assert.doesNotMatch(l.map((x) => (x.kind === "text" ? x.text : "x")).join(""), /\*\*|`|\]\(|^\||^#|^\s*[-*] |^ +\S|<\w/, `${lang}/${n}`);
    assert.doesNotMatch(text.replace(/^1\. .*(\n\d+\. .*)*/gm, ""), /^\d+\. /m, `${n}: un elenco comincia da 1`);
  }
});

/** How GitHub derives the name of a heading. */
const anchor = (t) => t.trim().toLowerCase().replace(/<[^>]*>|[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");
const anchors = (path) => new Set([...read(path).replace(/^```[\s\S]*?^```/gm, "").matchAll(/^#{1,6} +(.+)$/gm)].map((m) => anchor(m[1].replace(/\[([^\]]+)\]\([^)]+\)/g, "$1"))));

/** The file of this repository behind a full address: checked here, without the network. */
const REPO = /^https:\/\/(?:github\.com\/BiosBrick\/Shellhen\/(?:blob|raw|tree)|raw\.githubusercontent\.com\/BiosBrick\/Shellhen)\/main\/(.+)$/;

function broken(path, source) {
  const bad = [];
  const text = source.replace(/^```[\s\S]*?^```/gm, "").replace(/`[^`\n]*`/g, "");
  // In the .yml files of .github an address stands on its own, without Markdown around it.
  const links = [...[...text.matchAll(/\]\(([^)\s]+)\)|(?:src|href)="([^"]+)"/g)].map((m) => m[1] ?? m[2]), ...(path.endsWith(".yml") ? text.match(/https:\/\/[^\s"'<>)\]]+/g) ?? [] : [])];
  for (const link of new Set(links)) {
    const own = REPO.exec(link)?.[1];
    if (!own && /^https:\/\//.test(link)) continue;
    const [file, hash] = (own ?? link).split("#");
    const to = own ? decodeURIComponent(file.split("?")[0]) : file ? join(dirname(path), file) : path;
    if (!existsSync(to)) bad.push(`${path}: ${link}`);
    else if (hash && to.endsWith(".md") && !anchors(to).has(decodeURIComponent(hash))) bad.push(`${path}: ${link}, titolo non trovato`);
    // The docs folder can become a site: what is outside is not there.
    else if (!own && path.startsWith("docs/") && !to.startsWith("docs/")) bad.push(`${path}: ${link} esce da docs`);
  }
  return bad;
}

test("nessun collegamento rotto nei documenti", () => {
  const github = readdirSync(".github", { recursive: true }).map((n) => `.github/${n.replaceAll("\\", "/")}`).filter((n) => /\.(md|yml)$/.test(n));
  assert.ok(github.includes(".github/ISSUE_TEMPLATE/config.yml"));
  const all = [...github, ...readdirSync(".").filter((n) => n.endsWith(".md")), ...readdirSync("docs").filter((n) => n.endsWith(".md")).map((n) => `docs/${n}`),
    ...["it", "en"].flatMap((l) => names(l).map((n) => `${ROOT}/${l}/${n}`))];
  assert.deepEqual(all.flatMap((path) => broken(path, read(path))), []);
});

test("un collegamento rotto si trova anche con l'indirizzo intero", () => {
  const home = "https://github.com/BiosBrick/Shellhen";
  for (const link of [`${home}/raw/main/docs/missing.mp4`, `${home}/blob/main/README.md#missing`, "https://raw.githubusercontent.com/BiosBrick/Shellhen/main/missing.png"]) {
    assert.equal(broken("README.md", `[x](${link})`).length, 1, link);
    assert.equal(broken("README.md", `<a href="${link}">x</a>`).length, 1, link);
    assert.equal(broken(".github/ISSUE_TEMPLATE/config.yml", `    url: ${link}\n`).length, 1, link);
  }
  assert.deepEqual(broken("README.md", `[a](${home}/raw/main/docs/video.mp4) [b](${home}/blob/main/README.md#features) [c](${home}/issues) [d](https://example.com/missing)`), []);
});

test("le regole legali hanno le stesse parti nelle due lingue", () => {
  // Headings, items, table rows and technical names; the first line points to the other language.
  const bones = (path) => read(path).split("\n").map((l) => /^(#+|-|\||\d+\.)/.exec(l)?.[0]).filter(Boolean);
  assert.deepEqual(bones("LEGAL.md"), bones("LEGALE.md"));
  const names = (path) => [...read(path).matchAll(/`[^`]+`/g)].map((m) => m[0]);
  assert.deepEqual(names("LEGAL.md"), names("LEGALE.md"));
});

// ---- from errors to pages ----

const errors = JSON.parse(read(`${ROOT}/errori.json`));
const known = reader(Object.keys(en.ENGINE));
const help = (lang) => {
  const chain = lang === "it" ? [it] : [en];
  const engine = (t) => (lang === "it" ? t : engineText(t, known, chain));
  const tr = (t) => translate(t, [], chain, lang);
  return { ...load("src/trouble.ts", { "../docs/guide/errori.json": { default: errors, __esModule: true }, "./i18n": { tr, engine } }), tr, engine };
};

test("ogni pagina d'errore si apre dai suoi messaggi, che esistono ancora", () => {
  assert.deepEqual(errors.map((e) => `${e.page}.md`).sort(), names("it").filter((n) => n.startsWith("error-")));
  for (const lang of ["it", "en"]) {
    const { helpFor, tr, engine } = help(lang);
    for (const { page, texts, causes } of errors) {
      for (const t of texts) {
        assert.ok(t in en.UI || t in en.ENGINE, `${page}: il testo non c'è più: ${t}`);
        const raw = t.replace(/\{\d\}/g, "web-1");
        assert.equal(helpFor(t in en.UI ? tr(t) : engine(raw)), page, `${lang}: ${t}`);
      }
      for (const c of causes) assert.equal(helpFor(`web-1: ${c} (os error 1)`), page, c);
    }
    assert.equal(helpFor(engine("File troppo grande per l'editor")), null);
    assert.equal(helpFor(""), null);
  }
});

test("gli errori come arrivano dalla rete", () => {
  // The same texts the app shows: message from the engine and hint.
  for (const lang of ["it", "en"]) {
    const { helpFor, tr, engine } = help(lang);
    const out = {};
    const { explain } = load("src/api.ts", { "@tauri-apps/api/core": {}, "./diary": { trace() {} }, "./i18n": { tr: (t) => (typeof t === "string" ? tr(t) : t.join("")), engine } });
    for (const [message, page] of Object.entries({
      "failed to lookup address information: nodename nor servname provided, or not known": "error-address",
      "Connection refused (os error 61)": "error-refused",
      "Tempo scaduto: il server non risponde": "error-timeout",
      "No route to host (os error 65)": "error-timeout",
      "Accesso negato per anna": "error-sign-in",
      "Accesso negato per anna (publickey)": "error-sign-in",
      "No common key exchange algorithm": "error-old-device",
      "Il proxy 10.0.0.1:1080 non risponde: timed out": "error-proxy",
      "Connessione interrotta": "error-lost",
    })) out[message] = [helpFor(explain(message)), page];
    for (const [m, [got, want]] of Object.entries(out)) assert.equal(got, want, `${lang}: ${m}`);
  }
});

test("lettura del testo", () => {
  assert.deepEqual(parse("# Ciao\n\nUno **due** `tre` [quattro](x.md).\n\n1. a\n2. b\n\n- c\n\n> d\n\n```\ne\n\nf\n```\n![g](h.webp)"), [
    { kind: "title", level: 1, line: [{ kind: "text", text: "Ciao" }] },
    { kind: "text", line: [{ kind: "text", text: "Uno " }, { kind: "strong", text: "due" }, { kind: "text", text: " " }, { kind: "code", text: "tre" }, { kind: "text", text: " " }, { kind: "link", text: "quattro", to: "x.md" }, { kind: "text", text: "." }] },
    { kind: "list", ordered: true, items: [[{ kind: "text", text: "a" }], [{ kind: "text", text: "b" }]] },
    { kind: "list", ordered: false, items: [[{ kind: "text", text: "c" }]] },
    { kind: "note", line: [{ kind: "text", text: "d" }] },
    { kind: "code", text: "e\n\nf" },
    { kind: "image", alt: "g", src: "h.webp" },
  ]);
  // A fence that is never closed does not stop the reader.
  assert.deepEqual(parse("```\na"), [{ kind: "code", text: "a" }]);
});
