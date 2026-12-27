// Chiavi SSH, licenze, esportazione delle sessioni.
import { Channel, invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { isSsh, uid } from "./api";
import { openView, otherConns, tabs, type View } from "./terminal";
import { announce } from "./access";
import { dialog, fail, h, icon, toast } from "./ui";
import { tr } from "./i18n";
import { askHelp } from "./trouble";

interface Key {
  name: string;
  path: string;
  kind: string;
  fingerprint: string;
  public: string;
}

/** Resta finché il dispositivo lavora, e dice quando toccarlo. Restituisce come chiuderla. */
function waiting(touch: Channel<boolean>, stop: () => void): () => void {
  const title = h("h2", {}, tr("Parlo con il dispositivo…"));
  const text = h("p", {}, "");
  const d = h("dialog", {}, title, text, h("menu", {}, h("button", { type: "button", onclick: () => d.close() }, tr("Annulla"))));
  let over = false;
  touch.onmessage = (on) => {
    title.textContent = on ? tr("Tocca il dispositivo di sicurezza") : tr("Parlo con il dispositivo…");
    text.textContent = on ? tr("Quando lampeggia, toccalo. Se ha un PIN, può servire toccarlo di nuovo dopo averlo scritto.") : "";
    if (on && !over) announce(`${title.textContent}. ${text.textContent}`, true);
  };
  const back = document.activeElement as HTMLElement | null;
  d.onclose = () => { d.remove(); back?.focus(); if (!over) stop(); };
  document.body.append(d);
  d.showModal();
  return () => { over = true; d.close(); };
}

function keysView(): View {
  const list = h("div", { className: "keys" });
  const button = (text: string, run: () => Promise<unknown>) =>
    h("button", { type: "button", onclick: () => void run().catch(fail) }, text);

  async function refresh() {
    const keys = await invoke<Key[]>("keys_list");
    list.replaceChildren(
      ...keys.map((k) =>
        h("div", { className: "card", "data-tone": k.kind.toLowerCase().includes("ed25519") ? "green" : "blue" },
          h("span", { className: "badge" }, icon("key")),
          h("div", { className: "grow" }, h("strong", {}, k.name), h("small", {}, `${k.kind}\n${k.fingerprint}`)),
          button(tr("Copia pubblica"), async () => { await writeText(k.public); toast(tr("Chiave pubblica copiata")); }),
          button(tr("Installa su un server…"), () => install(k))),
      ),
    );
    if (!keys.length) list.append(h("div", { className: "nothing", "data-tone": "green" }, h("span", { className: "badge" }, icon("key")), h("strong", {}, tr("Nessuna chiave in ~/.ssh.")), h("p", {}, tr("Con una chiave entri nei server senza scrivere la password ogni volta."))));
  }

  const connected = () => tabs.filter((t) => isSsh(t.session) && t.connected && t.live);

  async function install(k: Key) {
    const ready = connected();
    if (!ready.length) return fail(tr("Prima apri una sessione sul server in cui installare la chiave"));
    const r = await dialog({
      title: tr("Installa chiave"),
      message: tr`${k.name} potrà accedere al server senza password, con l'utente della sessione.`,
      ok: tr("Installa"),
      fields: [{ name: "conn", label: "Server", type: "select", value: ready[0].connId, options: ready.map((t) => [t.connId, t.title]) }],
    });
    if (!r) return;
    await invoke("key_install", { connId: r.conn, public: k.public });
    toast(tr("Chiave installata"));
  }

  async function create() {
    const r = await dialog({
      title: tr("Nuova chiave Ed25519"),
      ok: tr("Crea"),
      fields: [
        { name: "name", label: tr("Nome del file"), value: "id_ed25519", required: true, hint: tr("Salvata in ~/.ssh. Le chiavi esistenti non vengono mai sovrascritte.") },
        { name: "a", label: "Passphrase", type: "password", hint: tr("Consigliata: protegge la chiave se il file viene copiato.") },
        { name: "b", label: tr("Ripeti passphrase"), type: "password" },
      ],
    });
    if (!r) return;
    if (r.a !== r.b) return fail(tr("Le passphrase non coincidono"));
    await invoke("key_generate", { name: r.name.trim(), passphrase: r.a });
    toast(tr("Chiave creata"));
    await refresh();
  }

  /** Una chiave il cui segreto sta in un dispositivo: la fa l'ssh-keygen del computer. */
  async function createOnDevice() {
    // Se qui non si può, meglio saperlo prima di scrivere qualcosa.
    await invoke("device_key_check");
    const r = await dialog({
      title: tr("Nuova chiave in un dispositivo di sicurezza"),
      message: tr("Collega il dispositivo. La parte segreta non ne uscirà mai: qui resta solo il file che lo indica."),
      ok: tr("Crea"),
      fields: [
        { name: "name", label: tr("Nome del file"), value: "id_ed25519_sk", required: true, hint: tr("Salvata in ~/.ssh. Le chiavi esistenti non vengono mai sovrascritte.") },
        { name: "kind", label: tr("Tipo"), type: "select", value: "ed25519", options: [["ed25519", tr("Ed25519, consigliato")], ["ecdsa", tr("ECDSA, per i dispositivi più vecchi")]] },
        { name: "a", label: "Passphrase", type: "password", hint: tr("Facoltativa: protegge il file. Non è il PIN del dispositivo, che viene chiesto dopo se serve.") },
        { name: "b", label: tr("Ripeti passphrase"), type: "password" },
      ],
    });
    if (!r) return;
    if (r.a !== r.b) return fail(tr("Le passphrase non coincidono"));
    const [runId, name] = [uid(), r.name.trim()];
    const touch = new Channel<boolean>();
    const wait = waiting(touch, () => void invoke("fleet_cancel", { runId }).catch(fail));
    // Il PIN lo chiede il motore, come le domande di una connessione.
    otherConns.add(runId);
    try {
      await invoke("device_key_create", { runId, name, kind: r.kind, passphrase: r.a, touch });
    } catch (e) {
      if (e === "Interrotto") return;
      throw e;
    } finally {
      otherConns.delete(runId);
      dispatchEvent(new CustomEvent("conn-ended", { detail: runId }));
      wait();
    }
    toast(tr("Chiave creata. Per usarla aggiungila all'agent SSH."), false, [tr("Come si fa"), () => askHelp("security-key")]);
    await refresh();
    const made = (await invoke<Key[]>("keys_list")).find((k) => k.name === name);
    if (made && connected().length) await install(made);
  }

  const onDevice = h("button", { type: "button", onclick: () => {
    onDevice.disabled = true;
    void createOnDevice().catch(fail).finally(() => { onDevice.disabled = false; });
  } }, tr("Chiave in un dispositivo…"));
  const add = h("button", { type: "button", className: "primary", onclick: () => void create().catch(fail) }, tr("Nuova chiave…"));
  return {
    el: h("div", { className: "view page" }, h("header", {}, h("div", { className: "grow" }, h("h2", {}, tr("Chiavi SSH")), h("small", {}, tr("Entra nei server senza password: installa la chiave una volta sola."))), onDevice, add), list),
    live: false,
    focus: () => void refresh().catch(fail),
  };
}

function licensesView(): View {
  const text = h("pre", {}, tr("Caricamento…"));
  return {
    el: h("div", { className: "view page" }, h("h2", {}, tr("Licenze di terze parti")), text),
    live: false,
    start: () => void invoke<string>("licenses").then((t) => { text.textContent = t; }, fail),
  };
}

export const openKeys = () => openView(tr("Chiavi SSH"), keysView);
export const openLicenses = () => openView(tr("Licenze"), licensesView);

const JSON_FILE = [{ name: "JSON", extensions: ["json"] }];

export async function exportSessions() {
  const path = await save({ title: tr("Esporta sessioni"), defaultPath: tr("sessioni.json"), filters: JSON_FILE });
  if (!path) return;
  const n = await invoke<number>("sessions_export", { path });
  toast(tr`Sessioni esportate: ${n}. Le password non sono incluse.`);
}
