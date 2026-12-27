// What the documents say about versions, systems and the CI, compared with the files they talk about.
//   npm run prove:unita
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const read = (path) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const build = read(".github/workflows/build.yml");
const guide = read("docs/pubblicare.md");
const { version, scripts } = JSON.parse(read("package.json"));

test("il numero di versione è lo stesso dappertutto", () => {
  const lock = JSON.parse(read("package-lock.json"));
  const places = {
    "package-lock.json": lock.version,
    "package-lock.json, pacchetto": lock.packages[""].version,
    "src-tauri/tauri.conf.json": JSON.parse(read("src-tauri/tauri.conf.json")).version,
    "src-tauri/Cargo.toml": /^version = "(.+)"/m.exec(read("src-tauri/Cargo.toml"))?.[1],
    "src-tauri/Cargo.lock": /^name = "shellhen"\nversion = "(.+)"/m.exec(read("src-tauri/Cargo.lock"))?.[1],
    "README.md": /badge\/version-([\d.]+)-/.exec(read("README.md"))?.[1],
    "README.it.md": /badge\/versione-([\d.]+)-/.exec(read("README.it.md"))?.[1],
  };
  for (const [path, found] of Object.entries(places)) {
    assert.equal(found, version, path);
    assert.ok(guide.includes(`\`${path.split(",")[0]}\``), `docs/pubblicare.md non nomina ${path}`);
  }
});

test("la procedura di pubblicazione nomina lavori, archivi e file che esistono", () => {
  const jobs = [...build.split("\njobs:\n")[1].matchAll(/^ {2}([\w-]+):$/gm)].map((m) => m[1]);
  const table = guide.split("## Che cosa fa la CI")[1].split("\n## ")[0];
  assert.deepEqual([...table.matchAll(/^\| `([\w-]+)` \|/gm)].map((m) => m[1]).sort(), jobs.sort());
  for (const name of ["Shellhen-SBOM", "Velocita", "Gestori"]) assert.ok(guide.includes(`\`${name}\``) && build.includes(`name: ${name}\n`), name);
  for (const [, path] of guide.matchAll(/`((?:scripts|src-tauri|docs)\/[\w./-]+)`/g)) assert.ok(existsSync(path), path);
  for (const [, name] of guide.matchAll(/npm run ([\w:]+)/g)) assert.ok(name in scripts, name);
});

test("i README elencano i sistemi che la CI compila", () => {
  const rows = { "ubuntu-22.04": "Linux (x64)", "ubuntu-22.04-arm": "Linux (ARM)", "windows-latest": "Windows (x64)", "windows-11-arm": "Windows (ARM)", "macos-latest": "macOS (Apple Silicon)", "macos-15-intel": "macOS (Intel)" };
  const matrix = JSON.parse(/\|\| '(\[.+\])'/.exec(build)[1]);
  for (const path of ["README.md", "README.it.md"]) {
    const found = [...read(path).matchAll(/^\| ((?:macOS|Windows|Linux) \([^)]+\)) \|/gm)].map((m) => m[1]);
    assert.deepEqual(found.sort(), matrix.map((os) => rows[os]).sort(), path);
  }
});

test("nella CI il motore AI non può mancare, su nessun sistema", () => {
  const must = new Function("platform", "arch", "process", `return ${/const must = (.+);/.exec(read("scripts/motore.mjs"))[1]}`);
  for (const platform of ["darwin", "linux", "win32"]) for (const arch of ["x64", "arm64"]) assert.equal(must(platform, arch, { env: { CI: "true" } }), true, `${platform} ${arch}`);
  assert.equal(must("win32", "arm64", { env: {} }), false);
});

test("la CI percorre le schermate della guida", () => {
  assert.match(read(".github/workflows/interfaccia.yml"), /run: npm run immagini -- --verifica\n/);
});

test("the list of components has what the attestation asks for", () => {
  const dir = mkdtempSync(join(tmpdir(), "shn-"));
  try {
    const make = (n) => {
      execFileSync(process.execPath, ["scripts/licenze.mjs", "--sbom", join(dir, n)], { stdio: "ignore" });
      return JSON.parse(readFileSync(join(dir, n), "utf8"));
    };
    const [a, b] = [make("a"), make("b")];
    assert.ok(a.bomFormat === "CycloneDX" && a.specVersion && a.components.length > 100);
    assert.match(a.serialNumber, /^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.equal(a.serialNumber, b.serialNumber);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
