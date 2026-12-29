// The images of the help pages, made in the browser with invented data: no need to build the app.
//   npm run immagini                makes the images in docs/guide again, then checks the help
//   npm run immagini -- --verifica  writes nothing: every screen can still be reached, pages are readable, errors lead to their page
import assert from "node:assert/strict";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { audit, auditFocus } from "../prove/accesso.mjs";
import { stage } from "../prove/velocita/pagina.mjs";

const only = process.argv.includes("--verifica");
const en = readFileSync("src/en.ts", "utf8");
/** The text on screen in the chosen language: the key is the Italian one. */
const word = (lang, text) => {
  if (lang === "it") return text;
  const m = en.match(new RegExp(`"${text.replace(/[.*+?^$()|[\]\\]/g, "\\$&")}": "([^"]+)"`));
  if (!m) throw new Error(`Manca la traduzione di: ${text}`);
  return m[1];
};

const data = readFileSync(new URL("../prove/guida/motore-finto.js", import.meta.url), "utf8");
let s;

/** A tab with the gestures we need, in the chosen language. */
async function start(lang) {
  const page = await s.open(`#${lang}`);
  await page.call("Emulation.setDeviceMetricsOverride", { width: 1160, height: 680, deviceScaleFactor: 1.5, mobile: false });
  await page.call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }, { name: "prefers-reduced-motion", value: "reduce" }] });
  await s.until(page, () => document.querySelectorAll("#home .conn").length >= 2, 90);
  const see = (selector, text = "") => s.until(page, `() => [...document.querySelectorAll(${JSON.stringify(selector)})].some((x) => x.checkVisibility() && x.textContent.includes(${JSON.stringify(text)}))`, 15);
  const click = async (selector, text = "", kind = "click") => {
    await see(selector, text);
    await page.run((q, t, k) => {
      const all = [...document.querySelectorAll(q)].filter((x) => x.checkVisibility() && x.textContent.includes(t));
      const el = all.find((x) => x.textContent.trim() === t) ?? all[0];
      const at = el.getBoundingClientRect();
      if (k === "click") el.click();
      else el.dispatchEvent(new MouseEvent(k, { bubbles: true, cancelable: true, clientX: at.x + 5, clientY: at.y + 5 }));
    }, selector, text, kind);
  };
  return { ...page, see, click, t: (text) => word(lang, text) };
}

/** Each image: how to reach the screen, and which part to keep. */
const SCENES = {
  "upload-site": async (p) => {
    await p.click("#home .conn", p.t("Sito del negozio"));
    await p.see(".commander .row", "stile.css");
    await p.see(".commander .row", "index.html");
    await p.run(() => {
      const row = [...document.querySelectorAll(".commander .row")].find((x) => x.textContent.includes("stile.css"));
      for (const n of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) row.dispatchEvent(new MouseEvent(n, { bubbles: true, cancelable: true }));
    });
  },
  "sign-in-key": async (p) => {
    await p.click(`#tools button[aria-label^="${p.t("Chiavi SSH")}"]`);
    await p.see(".keys", "id_ed25519");
  },
  "database-tunnel": async (p) => {
    await p.click("#side-tabs button", p.t("Tunnel"));
    await p.click("button", p.t("Tutti i tunnel"));
    await p.click("button", p.t("Nuovo tunnel…"));
    await p.click("dialog button", p.t("Continua"));
    await p.click("dialog button", "PostgreSQL");
    return "dialog";
  },
  "record-guide": async (p) => {
    await p.click("#home button", p.t("Guide"));
    await p.see(".guide", "git pull");
  },
  "error-host-key": async (p) => {
    await p.click("#home .conn", p.t("Server del database"));
    await s.until(p, () => window.guida.calls.some(([c]) => c === "connect"));
    await p.run(() => {
      const { connId } = window.guida.calls.find(([c]) => c === "connect")[1];
      window.guida.emit("prompt", { id: "p1", connId, ask: { kind: "hostchange", title: "La chiave di 192.0.2.20:22 è cambiata", message: "", fields: [], canRemember: false,
        change: { algorithm: "ssh-ed25519", known: [[12, "SHA256:Zp4mYt0c8QkXr2vN7sLhB1wEo5uGdJ9iKf3aTqRx6Ws"]], new: "SHA256:9sVdH2eKq7LmXc4PzRt8WnYb0JfAu5GoIi1TrEx3QyM" } } });
    });
    await p.see("dialog.keychange");
    return "dialog";
  },
};

/** Connection names are invented data, not texts of the app. */
const NAMES = { "Sito del negozio": "Shop website", "Server del database": "Database server" };

/** Walks through every scene. With --verifica it stops before the picture and leaves the files alone. */
async function images(lang) {
  assert.deepEqual(readdirSync(`docs/guide/${lang}`).filter((n) => n.endsWith(".webp")).sort(), Object.keys(SCENES).map((n) => `${n}.webp`).sort(), `${lang}: one scene for each image`);
  for (const [name, go] of Object.entries(SCENES)) {
    const p = await start(lang);
    p.t = (text) => (lang === "en" && NAMES[text]) || word(lang, text);
    const part = await go(p);
    await wait(600);
    // An error from the fake engine would end up in the image without anyone noticing.
    assert.deepEqual(await p.run(() => [...document.querySelectorAll(".toast.error")].map((t) => t.textContent)), [], `${lang}/${name}`);
    const clip = part && (await p.run((q) => { const r = document.querySelector(q).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, scale: 1 }; }, part));
    if (only) {
      assert.ok(!clip || (clip.width > 0 && clip.height > 0), `${lang}/${name}: nothing to show`);
      await p.close();
      continue;
    }
    const shot = await p.call("Page.captureScreenshot", { format: "webp", quality: 82, ...(clip && { clip }) });
    writeFileSync(`docs/guide/${lang}/${name}.webp`, Buffer.from(shot.data, "base64"));
    await p.close();
    console.log(`${lang}/${name}.webp`);
  }
  if (only) console.log(`${lang}: ${Object.keys(SCENES).length} schermate raggiunte`);
}

/** The help can be read, browsed and opened from errors. */
async function check(lang) {
  const p = await start(lang);
  const title = () => p.run(() => document.querySelector(".help-page h1")?.textContent);
  await p.click("#home button", p.t("Aiuto"));
  await p.see(".help .tape-list button");
  const pages = await p.run(() => [...document.querySelectorAll(".help .tape-list button")].map((b) => b.textContent));
  for (const name of pages) {
    await p.click(".help .tape-list button", name);
    assert.equal(await title(), name);
    // Images loaded, no Markdown marks left, nothing sticking out sideways.
    const bad = await p.run(async () => {
      const el = document.querySelector(".help-page");
      await Promise.all([...el.querySelectorAll("img")].map((i) => i.decode().catch(() => {})));
      return [...[...el.querySelectorAll("img")].filter((i) => !i.naturalWidth).map((i) => i.alt), ...(/\*\*|\]\(|```/.test(el.textContent) ? ["segni"] : []), ...(el.scrollWidth > el.clientWidth ? ["largo"] : [])];
    });
    assert.deepEqual(bad, [], name);
  }
  for (const theme of ["dark", "light"]) {
    await p.run((t) => { document.documentElement.dataset.theme = t; }, theme);
    await wait(300);
    assert.deepEqual([...(await p.run(audit)), ...(await p.run(auditFocus))], [], `accessibilità, ${theme}`);
  }
  const refused = /^# (.+)/.exec(readFileSync(`docs/guide/${lang}/error-refused.md`, "utf8"))[1];
  // From one page to another, without leaving the app.
  await p.click(".help .tape-list button", pages[0]);
  await p.click(".help-page a", await p.run(() => document.querySelector(".help-page a").textContent));
  assert.notEqual(await title(), pages[0]);
  await p.close();

  // A sign-in that fails leads to its page, from the terminal and from the file manager.
  for (const [name, view, button] of [["Server del database", ".xterm", ".help-bar button"], ["Sito del negozio", ".commander", ".commander .help-button"]]) {
    const e = await start(lang);
    await e.run(() => { window.guida.refuse = "192.0.2.20:22: Connection refused (os error 61)"; });
    await e.click("#home .conn", lang === "en" ? NAMES[name] : name);
    await e.see(view);
    await e.click(button, e.t("Come risolvere"));
    await e.see(".help-page h1", refused);
    await e.close();
  }

  // On top of a question the help is a window, and the question stays.
  const q = await start(lang);
  q.t = (text) => (lang === "en" && NAMES[text]) || word(lang, text);
  await SCENES["error-host-key"](q);
  await q.click(".keychange button", q.t("Come risolvere"));
  await q.see(".help-over h1", pages.find((x) => /chiave del server|server key/i.test(x)));
  assert.deepEqual([...(await q.run(audit))], [], "accessibilità, finestra dell'aiuto");
  await q.click(".help-over header button");
  await s.until(q, () => !document.querySelector(".help-over") && !!document.querySelector(".keychange:modal"), 5);
  await q.close();
  console.log(`${lang}: ${pages.length} pagine, tre errori aperti dal messaggio`);
}

/** At the smallest window size every command stays inside the window. */
async function small(lang) {
  const views = {
    home: async () => {},
    settings: (p) => p.click("#tools button.icon:last-child"),
    files: (p) => p.click("#home .conn", lang === "en" ? NAMES["Sito del negozio"] : "Sito del negozio"),
    guides: (p) => p.click("#home button", p.t("Guide")),
    help: (p) => p.click("#home button", p.t("Aiuto")),
    tunnels: async (p) => { await p.click("#side-tabs button", p.t("Tunnel")); await p.click("button", p.t("Tutti i tunnel")); },
    keys: (p) => p.click(`#tools button[aria-label^="${p.t("Chiavi SSH")}"]`),
    wizard: (p) => p.click("#home button.primary"),
  };
  await Promise.all(Object.entries(views).map(async ([name, go]) => {
    const p = await start(lang);
    await p.call("Emulation.setDeviceMetricsOverride", { width: 760, height: 480, deviceScaleFactor: 1, mobile: false });
    await go(p);
    await wait(400);
    const out = await p.run(() => {
      const top = [...document.querySelectorAll("dialog:modal")].pop() ?? document.body;
      const text = (e) => `${e.tagName} ${e.className} ${(e.getAttribute("aria-label") ?? e.textContent).trim().slice(0, 40)}`;
      // The tab strip scrolls on purpose when many tabs are open.
      const left = [...top.querySelectorAll("button, input, select, a, h1, h2")].filter((e) => e.checkVisibility() && !e.closest("#tabs")).filter((e) => {
        const r = e.getBoundingClientRect();
        if (r.width < 2) return false;
        // Cut by the window, or by a box that hides what does not fit.
        for (let b = e.parentElement; b; b = b.parentElement) {
          const q = b.getBoundingClientRect();
          if (getComputedStyle(b).overflowX !== "visible" && (r.right > q.right + 1 || r.left < q.left - 1)) return true;
        }
        return r.right > innerWidth + 1 || r.left < -1;
      });
      return left.map(text);
    });
    assert.deepEqual(out, [], `${lang}/${name}: outside a 760×480 window`);
    await p.close();
  }));
  console.log(`${lang}: ${Object.keys(views).length} schermate intere nella finestra più piccola`);
}

// A new page for the checks: it must find the images just made.
for (const job of [images, check, small]) {
  s = await stage("", data);
  try {
    for (const lang of ["it", "en"]) await job(lang);
  } finally {
    await s.close();
  }
}
