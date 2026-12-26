// Il motore AI: stesse garanzie su ogni sistema, qualunque cosa cambi nelle opzioni.
//   npm run prove:unita
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { generator, options, signing } from "./motore.mjs";

const read = (path) => readFileSync(path, "utf8");
const systems = ["darwin", "linux", "win32"].flatMap((p) => ["x64", "arm64"].map((a) => [p, a]));

test("il motore non può andare in rete da solo, su nessun sistema", () => {
  for (const [p, a] of systems) {
    const all = options(p, a);
    for (const off of ["LLAMA_OPENSSL=OFF", "LLAMA_SUBPROCESS=OFF", "GGML_RPC=OFF", "LLAMA_BUILD_UI=OFF", "BUILD_SHARED_LIBS=OFF", "GGML_NATIVE=OFF"]) assert.ok(all.includes(off), `${p} ${a}: ${off}`);
    assert.equal(new Set(all.map((o) => o.split("=")[0])).size, all.length, `${p} ${a}: un'opzione ripetuta`);
  }
  assert.equal(options("freebsd", "x64"), null);
  assert.equal(options("linux", "riscv64"), null);
});

test("le istruzioni del processore sono quelle che l'app controlla", () => {
  const able = read("src-tauri/src/ai.rs").split("fn able()")[1].split("\n}\n")[0];
  const checked = [...able.matchAll(/detected!\("(\w+)"\)/g)].map((m) => m[1]).sort();
  // SSE 4.2 e AVX ci sono sempre, dove c'è AVX2.
  const built = options("linux", "x64").flatMap((o) => /^GGML_(\w+)=ON$/.exec(o)?.[1].toLowerCase() ?? []).filter((x) => !["sse42", "avx"].includes(x)).sort();
  assert.deepEqual(checked, built);
  assert.ok(!options("linux", "arm64").some((o) => /AVX|SSE/.test(o)));
});

test("la scheda grafica solo dove è stata provata", () => {
  const metal = systems.filter(([p, a]) => options(p, a).includes("GGML_METAL=ON"));
  assert.deepEqual(metal, [["darwin", "arm64"]]);
  assert.deepEqual(generator("linux", "x64"), []);
});

test("il motore è in ogni pacchetto e la CI lo compila ovunque", () => {
  const { build, bundle } = JSON.parse(read("src-tauri/tauri.conf.json"));
  assert.equal(bundle.resources["engine/"], "engine/");
  assert.match(build.beforeBuildCommand, /npm run motore/);
  const step = read(".github/workflows/build.yml").replace(/\r\n/g, "\n").split("- name: Motore AI\n")[1].split("- ")[0];
  assert.doesNotMatch(step, /if:/);
});

test("il motore si firma con l'identità dell'app, e senza certificato resta la firma ad hoc", () => {
  assert.deepEqual(signing({}).args, ["-f", "-s", "-", "--options", "runtime"]);
  assert.equal(signing({ APPLE_SIGNING_IDENTITY: " " }).who, "-");
  assert.deepEqual(signing({ APPLE_SIGNING_IDENTITY: "Developer ID Application: Prova" }).args, ["-f", "-s", "Developer ID Application: Prova", "--options", "runtime", "--timestamp"]);
});

test("un motore già pronto si firma di nuovo solo se cambia l'identità, senza ricompilare", { skip: process.platform !== "darwin" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "shellhen-firma-"));
  try {
    const at = (...p) => join(dir, "src-tauri", ...p);
    for (const d of [at("engine"), at("target", "motore"), join(dir, "bin")]) mkdirSync(d, { recursive: true });
    writeFileSync(at("engine", "shellhen-ai"), "motore");
    const stamp = `${read("scripts/motore.mjs").match(/COMMIT = "(\w+)"/)[1]}\n${options("darwin", process.arch).join("\n")}\n`;
    writeFileSync(at("target", "motore", "fatto.txt"), stamp);
    // Una firma finta che si limita a scrivere come è stata chiamata. Senza git e cmake, ricompilare darebbe errore.
    writeFileSync(join(dir, "bin", "codesign"), `#!/bin/sh\necho "$*" >> "${join(dir, "firme")}"\n`);
    chmodSync(join(dir, "bin", "codesign"), 0o755);
    const run = (who) => execFileSync(process.execPath, [resolve("scripts/motore.mjs")], { cwd: dir, env: { PATH: join(dir, "bin"), ...(who && { APPLE_SIGNING_IDENTITY: who }) }, encoding: "utf8" });
    for (const who of ["", "", "Prova A", "Prova A", "Prova B", ""]) run(who);
    assert.deepEqual(readFileSync(join(dir, "firme"), "utf8").trim().split("\n").map((l) => /-s (.+) --options runtime/.exec(l)[1]), ["-", "Prova A", "Prova B", "-"]);
    assert.equal(readFileSync(at("target", "motore", "fatto.txt"), "utf8"), `${stamp}FIRMA=-\n`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
